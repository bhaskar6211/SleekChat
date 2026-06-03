import sqlite3
import os

DEFAULT_DB_PATH = 'chat_history.db'

def get_db_connection(db_path=DEFAULT_DB_PATH):
    """
    Establishes and returns a connection to the SQLite database.
    """
    # Ensure database folder exists if a path with subfolders is provided
    db_dir = os.path.dirname(db_path)
    if db_dir and not os.path.exists(db_dir):
        os.makedirs(db_dir, exist_ok=True)
    
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row  # Enables access by column names (e.g. row['user_message'])
    return conn

def init_db(db_path=DEFAULT_DB_PATH):
    """
    Initializes the SQLite database, creates sessions and messages tables,
    and migrates older database schemas if necessary.
    """
    conn = get_db_connection(db_path)
    cursor = conn.cursor()
    cursor.execute('PRAGMA foreign_keys = ON')
    
    # Create sessions table
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS sessions (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            model TEXT DEFAULT 'gemini-2.5-flash',
            system_instruction TEXT,
            temperature REAL DEFAULT 1.0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    
    # Migration check: inspect column info if messages already exists
    cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='messages'")
    table_exists = cursor.fetchone()
    
    if table_exists:
        cursor.execute("PRAGMA table_info(messages)")
        columns = [row['name'] for row in cursor.fetchall()]
        if 'session_id' not in columns:
            print("Database Migration: Adding session_id to messages table...", flush=True)
            # Rebuild table to support foreign keys properly
            cursor.execute("ALTER TABLE messages RENAME TO messages_old")
            cursor.execute('''
                CREATE TABLE messages (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    session_id TEXT NOT NULL,
                    sender TEXT NOT NULL,
                    text TEXT NOT NULL,
                    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY(session_id) REFERENCES sessions(id) ON DELETE CASCADE
                )
            ''')
            # Insert a default session to hold the old messages
            default_session_id = 'default_session'
            cursor.execute('''
                INSERT OR IGNORE INTO sessions (id, title, model, temperature)
                VALUES (?, ?, ?, ?)
            ''', (default_session_id, 'Imported History', 'gemini-2.5-flash', 1.0))
            
            # Copy messages over
            cursor.execute('''
                INSERT INTO messages (id, session_id, sender, text, timestamp)
                SELECT id, ?, sender, text, timestamp FROM messages_old
            ''', (default_session_id,))
            
            cursor.execute("DROP TABLE messages_old")
            print("Database Migration: Successfully completed.", flush=True)
    else:
        # Create fresh messages table
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT NOT NULL,
                sender TEXT NOT NULL,
                text TEXT NOT NULL,
                timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY(session_id) REFERENCES sessions(id) ON DELETE CASCADE
            )
        ''')
        
    conn.commit()
    conn.close()

def create_session(session_id, title, model='gemini-2.5-flash', system_instruction=None, temperature=1.0, db_path=DEFAULT_DB_PATH):
    """
    Creates a new chat session in the database.
    """
    conn = get_db_connection(db_path)
    cursor = conn.cursor()
    cursor.execute('''
        INSERT INTO sessions (id, title, model, system_instruction, temperature)
        VALUES (?, ?, ?, ?, ?)
    ''', (session_id, title, model, system_instruction, temperature))
    conn.commit()
    conn.close()

def get_session(session_id, db_path=DEFAULT_DB_PATH):
    """
    Retrieves settings for a specific session.
    """
    conn = get_db_connection(db_path)
    cursor = conn.cursor()
    cursor.execute('SELECT * FROM sessions WHERE id = ?', (session_id,))
    row = cursor.fetchone()
    conn.close()
    return dict(row) if row else None

def list_sessions(db_path=DEFAULT_DB_PATH):
    """
    Lists all sessions ordered by creation date descending.
    """
    conn = get_db_connection(db_path)
    cursor = conn.cursor()
    cursor.execute('SELECT * FROM sessions ORDER BY created_at DESC')
    rows = cursor.fetchall()
    conn.close()
    return [dict(row) for row in rows]

def update_session(session_id, title, model, system_instruction, temperature, db_path=DEFAULT_DB_PATH):
    """
    Updates configuration details of a session.
    """
    conn = get_db_connection(db_path)
    cursor = conn.cursor()
    cursor.execute('''
        UPDATE sessions
        SET title = ?, model = ?, system_instruction = ?, temperature = ?
        WHERE id = ?
    ''', (title, model, system_instruction, temperature, session_id))
    conn.commit()
    conn.close()

def delete_session(session_id, db_path=DEFAULT_DB_PATH):
    """
    Deletes a session and cascades deletes to all of its messages.
    """
    conn = get_db_connection(db_path)
    cursor = conn.cursor()
    cursor.execute('PRAGMA foreign_keys = ON')
    cursor.execute('DELETE FROM sessions WHERE id = ?', (session_id,))
    conn.commit()
    conn.close()

def save_message(session_id, sender, text, db_path=DEFAULT_DB_PATH):
    """
    Saves an individual chat message belonging to a specific session.
    """
    conn = get_db_connection(db_path)
    cursor = conn.cursor()
    cursor.execute('''
        INSERT INTO messages (session_id, sender, text)
        VALUES (?, ?, ?)
    ''', (session_id, sender, text))
    conn.commit()
    conn.close()

def save_conversation(session_id, user_message, bot_response, db_path=DEFAULT_DB_PATH):
    """
    Convenience method to save user message and bot response in a session.
    """
    save_message(session_id, 'user', user_message, db_path)
    save_message(session_id, 'bot', bot_response, db_path)

def load_history(session_id, db_path=DEFAULT_DB_PATH):
    """
    Loads all messages for a specific session ordered chronologically.
    """
    conn = get_db_connection(db_path)
    cursor = conn.cursor()
    try:
        cursor.execute('''
            SELECT id, session_id, sender, text, timestamp 
            FROM messages 
            WHERE session_id = ?
            ORDER BY timestamp ASC
        ''', (session_id,))
        rows = cursor.fetchall()
    except sqlite3.OperationalError:
        rows = []
    conn.close()
    return [dict(row) for row in rows]

def clear_history(session_id, db_path=DEFAULT_DB_PATH):
    """
    Deletes all messages associated with a specific session.
    """
    conn = get_db_connection(db_path)
    cursor = conn.cursor()
    cursor.execute('DELETE FROM messages WHERE session_id = ?', (session_id,))
    conn.commit()
    conn.close()
