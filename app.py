from flask import Flask, render_template, request, jsonify
import db
import os
import requests
import re
import datetime
from dotenv import load_dotenv
from google import genai
from google.genai import types

load_dotenv(override=True)

# Initialize Gemini Client if API key is provided
api_key = os.environ.get("GEMINI_API_KEY")
client = None
if api_key:
    try:
        client = genai.Client(api_key=api_key)
        print("Gemini API Client successfully initialized.", flush=True)
    except Exception as e:
        print(f"Error initializing Gemini client: {e}", flush=True)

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

@app.route('/')
def home():
    """
    Serves the main chat application interface.
    """
    return render_template('index.html')

@app.route('/chat', methods=['POST'])
def chat():
    """
    Processes chat messages sent by the user, generates a response,
    saves the messages individually to the database, and returns the response.
    """
    data = request.get_json()
    if not data or 'message' not in data:
        return jsonify({'error': 'Missing message content'}), 400
        
    user_message = data['message'].strip()
    
    # Save the user's message to the SQLite database
    db.save_message('user', user_message)
    
    # Generate bot response
    bot_response = generate_bot_response(user_message)
    
    # Save the bot's response to the SQLite database
    db.save_message('bot', bot_response)
    
    return jsonify({
        'user_message': user_message,
        'bot_response': bot_response
    })

@app.route('/history', methods=['GET'])
def get_history():
    """
    Retrieves all past conversations from the database.
    """
    try:
        history = db.load_history()
        return jsonify({'history': history})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/clear_history', methods=['POST'])
def clear_chat_history():
    """
    Clears all saved conversations.
    """
    try:
        db.clear_history()
        return jsonify({'success': True, 'message': 'History cleared successfully'})
    except Exception as e:
        return jsonify({'error': str(e)}), 500



def generate_bot_response(message):
    """
    Generates a response using the Google Gemini API if configured with context history,
    otherwise falls back to rule-based mock responses.
    """
    loc = get_user_location()
    location_str = f"{loc['city']}, {loc['region']}, {loc['country']}" if loc else "Unknown"

    api_key_val = os.environ.get("GEMINI_API_KEY")
    api_key_configured = api_key_val and api_key_val.strip() and api_key_val.strip() != "your_actual_api_key"
    api_error = None

    if client and api_key_configured:
        try:
            # Fetch past history from the database for conversation context
            past_messages = db.load_history()
            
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
            
            # Pass location as system instruction
            config = types.GenerateContentConfig(
                system_instruction=f"The user's current location is: {location_str}."
            )
            response = client.models.generate_content(
                model='gemini-2.5-flash',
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
        return "To clear your history, you can click the 'History' button at the top and select 'Clear History'."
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
                    "The Gemini API returned an authentication error. Please verify that your GEMINI_API_KEY in the .env file is valid and correct.\n\n"
                    f"Error details: {api_error}"
                )
            else:
                return (
                    f"⚠️ Gemini API Error:\n"
                    f"An error occurred while calling the Gemini API:\n"
                    f"{api_error}\n\n"
                    f"Please verify that your key is configured correctly in .env."
                )

        return (
            f"You said: \"{message}\"\n\n"
            "💡 *Tip:* To unlock full conversational AI answers, please open the `.env` file in the "
            "project directory and paste your Gemini API Key:\n"
            "`GEMINI_API_KEY=your_actual_api_key`"
        )

if __name__ == '__main__':
    # Running locally on http://localhost:5000
    # Include .env in extra_files to auto-reload server when API key updates
    app.run(debug=True, port=5000, extra_files=['.env'])
