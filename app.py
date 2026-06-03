from flask import Flask, render_template, request, jsonify
import db
import os
import requests
import re
import datetime
import uuid
from dotenv import load_dotenv
from google import genai
from google.genai import types

load_dotenv(override=True)

# Initialize global fallback Gemini Client if API key is provided
api_key = os.environ.get("GEMINI_API_KEY")
client = None
if api_key:
    try:
        client = genai.Client(api_key=api_key)
        print("Default Gemini API Client successfully initialized.", flush=True)
    except Exception as e:
        print(f"Error initializing default Gemini client: {e}", flush=True)

app = Flask(__name__)

# Initialize database table on server startup
db.init_db()

def get_user_location():
    """
    Fetches the user's location based on their public IP address.
    Since this runs locally, the server's public IP matches the user's.
    """
    try:
        response = requests.get('http://ip-api.com/json', timeout=3)
        if response.status_code == 200:
            data = response.json()
            if data.get('status') == 'success':
                return {
                    'city': data.get('city'),
                    'region': data.get('regionName'),
                    'country': data.get('country')
                }
    except Exception as e:
        print(f"Error fetching user location: {e}")
    return None

def safe_eval_math(expression):
    """
    Safely parses and evaluates basic mathematical expressions.
    """
    # Pre-process 'x' or 'X' to '*'
    expr = expression.strip().replace('x', '*').replace('X', '*')
    # Validate character set to prevent code injection
    if re.match(r'^[\d\s\+\-\*\/\(\)\.]+$', expr):
        try:
            # Evaluate within empty globals/locals context
            result = eval(expr, {"__builtins__": None}, {})
            if isinstance(result, float) and result.is_integer():
                result = int(result)
            return f"The answer to that calculation is {result}."
        except Exception:
            pass
    return None

def get_client_for_request():
    """
    Retrieves the Gemini API client configured for the current request.
    If the request contains the 'X-Gemini-API-Key' header, it initializes a custom client.
    Otherwise, it falls back to the global default client.
    """
    api_key_override = request.headers.get("X-Gemini-API-Key")
    if api_key_override and api_key_override.strip() and api_key_override.strip() != "undefined" and api_key_override.strip() != "null":
        try:
            custom_client = genai.Client(api_key=api_key_override.strip())
            return custom_client, True
        except Exception as e:
            print(f"Error initializing client with user-provided key: {e}", flush=True)
    return client, False

@app.route('/')
def home():
    """
    Serves the main chat application interface.
    """
    return render_template('index.html')

# --- Session Management Endpoints ---

@app.route('/sessions', methods=['GET'])
def get_sessions():
    """
    Lists all active chat sessions.
    """
    try:
        sessions = db.list_sessions()
        return jsonify({'sessions': sessions})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/sessions', methods=['POST'])
def create_session():
    """
    Creates a new chat session.
    """
    try:
        data = request.get_json() or {}
        session_id = data.get('id') or str(uuid.uuid4())
        title = data.get('title', 'New Chat').strip()
        model = data.get('model', 'gemini-2.5-flash')
        system_instruction = data.get('system_instruction', '')
        temperature = float(data.get('temperature', 1.0))
        
        db.create_session(session_id, title, model, system_instruction, temperature)
        session = db.get_session(session_id)
        return jsonify({'success': True, 'session': session})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/sessions/<session_id>', methods=['PUT'])
def update_session(session_id):
    """
    Updates configuration and title for an existing chat session.
    """
    try:
        data = request.get_json() or {}
        session = db.get_session(session_id)
        if not session:
            return jsonify({'error': 'Session not found'}), 404
            
        title = data.get('title', session['title']).strip()
        model = data.get('model', session['model'])
        system_instruction = data.get('system_instruction', session['system_instruction'])
        temperature = float(data.get('temperature', session['temperature']))
        
        db.update_session(session_id, title, model, system_instruction, temperature)
        updated = db.get_session(session_id)
        return jsonify({'success': True, 'session': updated})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/sessions/<session_id>', methods=['DELETE'])
def delete_session(session_id):
    """
    Deletes a session and its message logs.
    """
    try:
        db.delete_session(session_id)
        return jsonify({'success': True, 'message': 'Session deleted successfully'})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/history/<session_id>', methods=['GET'])
def get_history(session_id):
    """
    Retrieves all past messages in a specific session.
    """
    try:
        history = db.load_history(session_id)
        return jsonify({'history': history})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/clear_history/<session_id>', methods=['POST'])
def clear_chat_history(session_id):
    """
    Clears all saved messages for a specific session.
    """
    try:
        db.clear_history(session_id)
        return jsonify({'success': True, 'message': 'History cleared successfully'})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# --- Chat Endpoint ---

@app.route('/chat', methods=['POST'])
def chat():
    """
    Processes chat messages sent by the user in a session, generates a response,
    saves both messages in the session, and returns the response.
    """
    data = request.get_json()
    if not data or 'message' not in data:
        return jsonify({'error': 'Missing message content'}), 400
        
    user_message = data['message'].strip()
    session_id = data.get('session_id')
    
    if not session_id:
        return jsonify({'error': 'Missing session ID'}), 400
        
    # Check if session exists; auto-create if not (with truncated user message as title)
    session = db.get_session(session_id)
    if not session:
        title = user_message[:40] + ('...' if len(user_message) > 40 else '')
        db.create_session(session_id, title)
        session = db.get_session(session_id)
        
    # Save the user's message to the session
    db.save_message(session_id, 'user', user_message)
    
    # Generate bot response
    bot_response = generate_bot_response(session_id, user_message)
    
    # Save the bot's response to the session
    db.save_message(session_id, 'bot', bot_response)
    
    return jsonify({
        'user_message': user_message,
        'bot_response': bot_response,
        'session': session
    })

def generate_bot_response(session_id, message):
    """
    Generates a response using the Google Gemini API (if key is available) with session context history,
    otherwise falls back to rule-based mock responses.
    """
    loc = get_user_location()
    location_str = f"{loc['city']}, {loc['region']}, {loc['country']}" if loc else "Unknown"

    # Load session settings
    session = db.get_session(session_id)
    model = session['model'] if (session and session.get('model')) else 'gemini-2.5-flash'
    sys_instruction = session['system_instruction'] if (session and session.get('system_instruction')) else ''
    temperature = session['temperature'] if (session and session.get('temperature') is not None) else 1.0

    # Retrieve Client & Check API Key status
    req_client, is_override = get_client_for_request()
    api_key_val = os.environ.get("GEMINI_API_KEY")
    api_key_configured = is_override or (api_key_val and api_key_val.strip() and api_key_val.strip() != "your_actual_api_key")
    api_error = None

    if req_client and api_key_configured:
        try:
            # Fetch past history from the database for conversation context
            past_messages = db.load_history(session_id)
            
            # Format history for the Gemini API (using the last 20 messages)
            contents = []
            for msg in past_messages[-20:]:
                role = "user" if msg['sender'] == 'user' else "model"
                contents.append(types.Content(
                    role=role, 
                    parts=[types.Part.from_text(text=msg['text'])]
                ))
            
            # Ensure the current message is at the end of contents
            if not contents or contents[-1].role != "user" or contents[-1].parts[0].text != message:
                contents.append(types.Content(
                    role="user", 
                    parts=[types.Part.from_text(text=message)]
                ))
            
            # Construct a comprehensive system instruction including location
            location_context = f"The user's current location is: {location_str}."
            full_sys_instruction = f"{sys_instruction}\n{location_context}" if sys_instruction else location_context
            
            # Pass location as system instruction
            config = types.GenerateContentConfig(
                system_instruction=full_sys_instruction.strip(),
                temperature=temperature
            )
            
            response = req_client.models.generate_content(
                model=model,
                contents=contents,
                config=config
            )
            if response.text:
                return response.text.strip()
        except Exception as e:
            import traceback
            traceback.print_exc()
            print(f"Gemini API generation failed: {e}. Falling back to rule-based system.", flush=True)
            api_error = str(e)

    # Rule-based fallback system
    msg = message.lower()
    
    # 1. Location check
    if "where am i" in msg or "my location" in msg or "where do i live" in msg or "where i am" in msg:
        if loc:
            return f"Based on your IP address, you are located in {loc['city']}, {loc['region']}, {loc['country']}. 📍"
        else:
            return "I couldn't retrieve your exact location right now. Please check your internet connection."

    # 2. Date and time check
    if "time" in msg or "date" in msg or "day" in msg:
        now = datetime.datetime.now()
        return f"Today is {now.strftime('%A, %B %d, %Y')}, and the current time is {now.strftime('%I:%M %p')}. ⏰"

    # 3. Safe math evaluation
    math_res = safe_eval_math(message)
    if math_res:
        return math_res

    # 4. Keyword answers
    if "hello" in msg or "hi" in msg or "hey" in msg:
        return "Hello there! How can I assist you today? 👋"
    elif "help" in msg:
        return "I can chat with you, help brainstorm ideas, or keep track of our conversation history! Just type a message. 🚀"
    elif "your name" in msg or "who are you" in msg:
        return "I am Gemini, your helpful AI assistant. Nice to meet you! 🤖"
    elif "clear" in msg:
        return "To clear this session's history, click the 'Clear' button at the top right of the message container."
    elif "thank" in msg:
        return "You're very welcome! Let me know if you need anything else. 😊"
    else:
        if api_key_configured and api_error:
            if "429" in api_error or "RESOURCE_EXHAUSTED" in api_error:
                return (
                    "⚠️ Gemini API Error (Quota Exceeded):\n"
                    "Your Gemini API Key is configured, but the daily free tier limit has been exhausted (20 requests per day).\n\n"
                    "Please wait for the quota to reset, or check your billing settings on Google AI Studio.\n\n"
                    "In the meantime, you can still ask me for the date/time, your location, or basic math calculations."
                )
            elif "400" in api_error or "API_KEY_INVALID" in api_error or "invalid" in api_error.lower():
                return (
                    "⚠️ Gemini API Error (Invalid API Key):\n"
                    "The Gemini API returned an authentication error. Please verify that your API Key is valid and correct.\n\n"
                    f"Error details: {api_error}"
                )
            else:
                return (
                    f"⚠️ Gemini API Error:\n"
                    f"An error occurred while calling the Gemini API:\n"
                    f"{api_error}\n\n"
                    f"Please verify that your key is configured correctly in settings."
                )

        return (
            f"You said: \"{message}\"\n\n"
            "💡 *Tip:* To unlock full conversational AI answers, please open **Settings** (gear icon) in the bottom left "
            "and enter your Gemini API Key."
        )

if __name__ == '__main__':
    # Running locally on http://localhost:5000
    # Include .env in extra_files to auto-reload server when API key updates
    app.run(debug=True, port=5000, extra_files=['.env'])
