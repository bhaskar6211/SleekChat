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
    Initializes the SQLite database and creates the messages table if it does not exist.
    """
    conn = get_db_connection(db_path)
    cursor = conn.cursor()
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            sender TEXT NOT NULL,
            text TEXT NOT NULL,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    conn.commit()
    conn.close()

def save_message(sender, text, db_path=DEFAULT_DB_PATH):
    """
    Saves an individual chat message to the SQLite database.
    """
    conn = get_db_connection(db_path)
    cursor = conn.cursor()
    cursor.execute('''
        INSERT INTO messages (sender, text)
        VALUES (?, ?)
    ''', (sender, text))
    conn.commit()
    conn.close()

def save_conversation(user_message, bot_response, db_path=DEFAULT_DB_PATH):
    """
    Backwards compatibility: saves user message and bot response as two separate rows.
    """
    save_message('user', user_message, db_path)
    save_message('bot', bot_response, db_path)

def load_history(db_path=DEFAULT_DB_PATH):
    """
    Retrieves all past messages from the SQLite database in chronological order.
    Returns a list of dictionaries with id, sender, text, and timestamp.
    """
    conn = get_db_connection(db_path)
    cursor = conn.cursor()
    try:
        cursor.execute('''
            SELECT id, sender, text, timestamp 
            FROM messages 
            ORDER BY timestamp ASC
        ''')
        rows = cursor.fetchall()
    except sqlite3.OperationalError:
        rows = []
    conn.close()
    
    # Convert sqlite3.Row objects to standard python dictionaries
    history = []
    for row in rows:
        history.append({
            'id': row['id'],
            'sender': row['sender'],
            'text': row['text'],
            'timestamp': row['timestamp']
        })
    return history

def clear_history(db_path=DEFAULT_DB_PATH):
    """
    Deletes all records from the messages table.
    """
    conn = get_db_connection(db_path)
    cursor = conn.cursor()
    cursor.execute('DELETE FROM messages')
    conn.commit()
    conn.close()
