document.addEventListener('DOMContentLoaded', () => {
    // DOM Elements
    const chatForm = document.getElementById('chat-form');
    const chatInput = document.getElementById('chat-input');
    const sendBtn = document.getElementById('send-btn');
    const chatMessages = document.getElementById('chat-messages');
    
    const historyBtn = document.getElementById('history-btn');
    const historyDrawerOverlay = document.getElementById('history-drawer-overlay');
    const closeDrawerBtn = document.getElementById('close-drawer-btn');
    const historyItems = document.getElementById('history-items');
    const clearHistoryBtn = document.getElementById('clear-history-btn');

    // --- Helper Functions ---

    /**
     * Appends a message bubble to the chat messages feed
     * @param {string} text - Message content
     * @param {string} sender - 'user' or 'bot' or 'system'
     */
    function appendMessage(text, sender) {
        const messageDiv = document.createElement('div');
        messageDiv.classList.add('message', sender);
        
        const contentDiv = document.createElement('div');
        contentDiv.classList.add('message-content');
        contentDiv.innerText = text;
        
        messageDiv.appendChild(contentDiv);
        chatMessages.appendChild(messageDiv);
        scrollToBottom();
    }

    /**
     * Scrolls the chat feed to the latest message
     */
    function scrollToBottom() {
        chatMessages.scrollTop = chatMessages.scrollHeight;
    }

    /**
     * Formats database datetime string to a beautiful local representation
     * @param {string} timestampStr - DATETIME string from SQLite
     */
    function formatTimestamp(timestampStr) {
        if (!timestampStr) return '';
        // SQLite uses UTC, so let's convert to readable localized date-time
        // Standard SQLite string: 'YYYY-MM-DD HH:MM:SS'
        // Replace space with T to parse correctly as UTC
        const utcDate = new Date(timestampStr.replace(' ', 'T') + 'Z');
        if (isNaN(utcDate.getTime())) {
            return timestampStr; // Fallback to raw string
        }
        return utcDate.toLocaleString(undefined, {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
    }

    // --- Event Handlers & API Calls ---

    // Send chat message
    chatForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        
        const message = chatInput.value.trim();
        if (!message) return;
        
        // Append user message to UI
        appendMessage(message, 'user');
        chatInput.value = '';
        
        // Disable UI controls while waiting for API
        chatInput.disabled = true;
        sendBtn.disabled = true;
        
        try {
            const response = await fetch('/chat', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ message: message })
            });
            
            if (!response.ok) {
                throw new Error('Server responded with an error');
            }
            
            const data = await response.json();
            
            // Append bot message to UI
            appendMessage(data.bot_response, 'bot');
        } catch (error) {
            console.error('Error sending message:', error);
            appendMessage('Oops! I encountered an issue sending your message. Please try again.', 'bot');
        } finally {
            // Re-enable UI controls
            chatInput.disabled = false;
            sendBtn.disabled = false;
            chatInput.focus();
        }
    });

    // Toggle History Drawer (Open)
    historyBtn.addEventListener('click', async () => {
        historyDrawerOverlay.classList.remove('hidden');
        document.body.style.overflow = 'hidden'; // Prevent main page scrolling
        await fetchAndRenderHistory();
    });

    // Toggle History Drawer (Close via Close Button)
    closeDrawerBtn.addEventListener('click', () => {
        historyDrawerOverlay.classList.add('hidden');
        document.body.style.overflow = '';
    });

    // Close History Drawer (Click on backdrop)
    historyDrawerOverlay.addEventListener('click', (e) => {
        if (e.target === historyDrawerOverlay) {
            historyDrawerOverlay.classList.add('hidden');
            document.body.style.overflow = '';
        }
    });

    /**
     * Fetches historical conversations and updates the drawer content
     */
    async function fetchAndRenderHistory() {
        historyItems.innerHTML = '<div style="text-align: center; color: var(--text-muted);">Loading history...</div>';
        
        try {
            const response = await fetch('/history');
            if (!response.ok) {
                throw new Error('Failed to load history');
            }
            
            const data = await response.json();
            const history = data.history || [];
            
            historyItems.innerHTML = '';
            
            // Critical check: Handle the case where the database is empty
            if (history.length === 0) {
                historyItems.innerHTML = `
                    <div class="history-empty-state">
                        <div class="empty-icon">📂</div>
                        <div class="empty-text">No history yet</div>
                    </div>
                `;
                return;
            }
            
            // Render history cards
            history.forEach(item => {
                const card = document.createElement('div');
                card.classList.add('history-card');
                card.classList.add(item.sender === 'user' ? 'history-card-user' : 'history-card-bot');
                
                const timeSpan = document.createElement('span');
                timeSpan.classList.add('history-time');
                timeSpan.innerText = formatTimestamp(item.timestamp);
                
                const textP = document.createElement('p');
                textP.classList.add(item.sender === 'user' ? 'history-item-q' : 'history-item-a');
                textP.innerHTML = `<strong>${item.sender === 'user' ? 'You' : 'Bot'}:</strong> ${escapeHTML(item.text)}`;
                
                card.appendChild(timeSpan);
                card.appendChild(textP);
                historyItems.appendChild(card);
            });
            
        } catch (error) {
            console.error('Error fetching history:', error);
            historyItems.innerHTML = '<div style="text-align: center; color: var(--color-danger);">Error loading history.</div>';
        }
    }

    // Clear History Action
    clearHistoryBtn.addEventListener('click', async () => {
        if (!confirm('Are you sure you want to clear all conversation history? This cannot be undone.')) {
            return;
        }
        
        try {
            const response = await fetch('/clear_history', {
                method: 'POST'
            });
            
            if (!response.ok) {
                throw new Error('Failed to clear history');
            }
            
            // Render empty state immediately
            historyItems.innerHTML = `
                <div class="history-empty-state">
                    <div class="empty-icon">📂</div>
                    <div class="empty-text">No history yet</div>
                </div>
            `;
            
            // Notify in main chat
            appendMessage('Conversation history has been cleared successfully.', 'system-message');
            
        } catch (error) {
            console.error('Error clearing history:', error);
            alert('Failed to clear history. Please try again.');
        }
    });

    /**
     * Simple helper to prevent HTML injection in messages
     */
    function escapeHTML(str) {
        return str
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }
});
