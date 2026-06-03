document.addEventListener('DOMContentLoaded', () => {
    // --- State Variables ---
    let activeSessionId = localStorage.getItem('active_session_id') || null;
    let sessionsCache = [];

    // --- DOM Elements ---
    const chatForm = document.getElementById('chat-form');
    const chatInput = document.getElementById('chat-input');
    const sendBtn = document.getElementById('send-btn');
    const chatMessages = document.getElementById('chat-messages');
    
    // Sidebar Elements
    const sidebar = document.getElementById('sidebar');
    const sidebarToggleBtn = document.getElementById('sidebar-toggle-btn');
    const sidebarCloseBtn = document.getElementById('sidebar-close-btn');
    const sidebarBackdrop = document.getElementById('sidebar-backdrop');
    const newChatBtn = document.getElementById('new-chat-btn');
    const sessionsList = document.getElementById('sessions-list');
    
    // Header & Details
    const activeSessionTitle = document.getElementById('active-session-title');
    const activeSessionModel = document.getElementById('active-session-model');
    const clearSessionBtn = document.getElementById('clear-session-btn');
    const typingIndicator = document.getElementById('typing-indicator');

    // Settings Modal Elements
    const settingsModal = document.getElementById('settings-modal');
    const settingsTriggerBtn = document.getElementById('settings-trigger-btn');
    const settingsCloseBtn = document.getElementById('settings-close-btn');
    const settingsCancelBtn = document.getElementById('settings-cancel-btn');
    const settingsSaveBtn = document.getElementById('settings-save-btn');
    
    const settingsApiKey = document.getElementById('settings-api-key');
    const settingsModel = document.getElementById('settings-model');
    const settingsTemperature = document.getElementById('settings-temperature');
    const tempValLabel = document.getElementById('temperature-val-label');
    const settingsSystemInstruction = document.getElementById('settings-system-instruction');
    
    const apiStatusDot = document.getElementById('api-status-dot');
    const apiStatusText = document.getElementById('api-status-text');

    // --- Initialization ---
    initApp();

    async function initApp() {
        updateAPIKeyStatus();
        setupEventListeners();
        await refreshSessionsList();
        
        // If there was an active session restored, load its messages
        if (activeSessionId && sessionsCache.some(s => s.id === activeSessionId)) {
            await selectSession(activeSessionId);
        } else if (sessionsCache.length > 0) {
            await selectSession(sessionsCache[0].id);
        } else {
            showEmptyState();
        }
    }

    // --- Setup Listeners ---
    function setupEventListeners() {
        // Mobile Sidebar Toggles
        sidebarToggleBtn.addEventListener('click', openSidebar);
        sidebarCloseBtn.addEventListener('click', closeSidebar);
        sidebarBackdrop.addEventListener('click', closeSidebar);

        // Session Actions
        newChatBtn.addEventListener('click', handleCreateNewChat);
        clearSessionBtn.addEventListener('click', handleClearSessionHistory);

        // Input Box Auto-Resize & Key Handling
        chatInput.addEventListener('input', autoResizeTextarea);
        chatInput.addEventListener('keydown', handleTextareaKeydown);

        // Chat Form Submission
        chatForm.addEventListener('submit', handleChatSubmit);

        // Settings Modal Controls
        settingsTriggerBtn.addEventListener('click', openSettingsModal);
        settingsCloseBtn.addEventListener('click', closeSettingsModal);
        settingsCancelBtn.addEventListener('click', closeSettingsModal);
        settingsSaveBtn.addEventListener('click', saveSettings);
        
        settingsTemperature.addEventListener('input', () => {
            tempValLabel.innerText = settingsTemperature.value;
        });

        // Close modal clicking backdrop
        settingsModal.addEventListener('click', (e) => {
            if (e.target === settingsModal) {
                closeSettingsModal();
            }
        });
    }

    // --- Mobile Sidebar Controls ---
    function openSidebar() {
        sidebar.classList.add('open');
        sidebarBackdrop.classList.remove('hidden');
    }

    function closeSidebar() {
        sidebar.classList.remove('open');
        sidebarBackdrop.classList.add('hidden');
    }

    // --- Textarea Expand & Key Events ---
    function autoResizeTextarea() {
        chatInput.style.height = 'auto';
        chatInput.style.height = Math.min(chatInput.scrollHeight, 180) + 'px';
    }

    function handleTextareaKeydown(e) {
        // Enter sends the message, Shift+Enter adds newline
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            chatForm.dispatchEvent(new Event('submit'));
        }
    }

    // --- API Key local handling ---
    function getStoredAPIKey() {
        return localStorage.getItem('gemini_api_key') || '';
    }

    function updateAPIKeyStatus() {
        const customKey = getStoredAPIKey();
        if (customKey.trim()) {
            apiStatusDot.className = 'status-dot active';
            apiStatusText.innerText = 'Custom Key Active';
        } else {
            apiStatusDot.className = 'status-dot';
            apiStatusText.innerText = 'Using default API Key';
        }
    }

    // --- Session List Rendering ---
    async function refreshSessionsList() {
        try {
            const response = await fetch('/sessions', {
                headers: getAuthHeaders()
            });
            if (!response.ok) throw new Error('Failed to fetch sessions');
            
            const data = await response.json();
            sessionsCache = data.sessions || [];
            
            renderSessionsList();
        } catch (error) {
            console.error('Error listing sessions:', error);
        }
    }

    function renderSessionsList() {
        sessionsList.innerHTML = '';
        
        if (sessionsCache.length === 0) {
            sessionsList.innerHTML = '<div style="font-size: 0.8rem; color: var(--text-muted); text-align: center; padding: 1rem;">No chats yet</div>';
            return;
        }

        sessionsCache.forEach(session => {
            const isActive = session.id === activeSessionId;
            
            const item = document.createElement('div');
            item.className = `session-item ${isActive ? 'active' : ''}`;
            item.dataset.id = session.id;
            
            // Session title and icon
            const infoDiv = document.createElement('div');
            infoDiv.className = 'session-info';
            
            const iconSpan = document.createElement('span');
            iconSpan.className = 'session-icon';
            iconSpan.innerText = '💬';
            
            const titleSpan = document.createElement('span');
            titleSpan.className = 'session-title';
            titleSpan.innerText = session.title;
            
            infoDiv.appendChild(iconSpan);
            infoDiv.appendChild(titleSpan);
            item.appendChild(infoDiv);
            
            // Action buttons (rename & delete)
            const actionsDiv = document.createElement('div');
            actionsDiv.className = 'session-actions';
            
            const renameBtn = document.createElement('button');
            renameBtn.className = 'session-action-btn';
            renameBtn.innerHTML = '✏️';
            renameBtn.title = 'Rename Chat';
            renameBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                handleRenameSession(session.id, session.title);
            });
            
            const deleteBtn = document.createElement('button');
            deleteBtn.className = 'session-action-btn delete-btn';
            deleteBtn.innerHTML = '🗑️';
            deleteBtn.title = 'Delete Chat';
            deleteBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                handleDeleteSession(session.id);
            });
            
            actionsDiv.appendChild(renameBtn);
            actionsDiv.appendChild(deleteBtn);
            item.appendChild(actionsDiv);
            
            // Switch session on click
            item.addEventListener('click', () => {
                if (activeSessionId !== session.id) {
                    selectSession(session.id);
                    closeSidebar(); // Close drawer on mobile
                }
            });
            
            sessionsList.appendChild(item);
        });
    }

    // --- Switch/Select Session ---
    async function selectSession(sessionId) {
        activeSessionId = sessionId;
        localStorage.setItem('active_session_id', sessionId);
        
        // Highlight active session
        document.querySelectorAll('.session-item').forEach(el => {
            el.classList.toggle('active', el.dataset.id === sessionId);
        });
        
        const session = sessionsCache.find(s => s.id === sessionId);
        if (session) {
            activeSessionTitle.innerText = session.title;
            activeSessionModel.innerText = session.model;
            
            // Load messages for this session
            await loadSessionMessages(sessionId);
        }
    }

    // --- Load Messages ---
    async function loadSessionMessages(sessionId) {
        chatMessages.innerHTML = '<div style="text-align: center; color: var(--text-muted); padding: 2rem;">Loading messages...</div>';
        
        try {
            const response = await fetch(`/history/${sessionId}`, {
                headers: getAuthHeaders()
            });
            if (!response.ok) throw new Error('Failed to load message history');
            
            const data = await response.json();
            const history = data.history || [];
            
            chatMessages.innerHTML = '';
            
            if (history.length === 0) {
                showEmptyState();
                return;
            }
            
            history.forEach(item => {
                appendMessageMarkup(item.text, item.sender);
            });
            scrollToBottom();
        } catch (error) {
            console.error('Error fetching messages:', error);
            chatMessages.innerHTML = '<div style="text-align: center; color: var(--color-danger); padding: 2rem;">Error loading messages.</div>';
        }
    }

    function showEmptyState() {
        chatMessages.innerHTML = `
            <div class="empty-state">
                <div class="empty-sparkle">💬</div>
                <h2>Welcome to SleekChat</h2>
                <p>Start a new conversation or select one from the sidebar. Your settings (system instruction, model, temperature) are saved locally per session!</p>
            </div>
        `;
        activeSessionTitle.innerText = 'Start a Conversation';
        activeSessionModel.innerText = 'gemini-2.5-flash';
    }

    // --- Headers Helper ---
    function getAuthHeaders() {
        const headers = {
            'Content-Type': 'application/json'
        };
        const key = getStoredAPIKey();
        if (key.trim()) {
            headers['X-Gemini-API-Key'] = key.trim();
        }
        return headers;
    }

    // --- Create Session ---
    async function handleCreateNewChat() {
        const tempId = 'session_' + Date.now();
        const defaultTitle = 'New Chat';
        
        try {
            const response = await fetch('/sessions', {
                method: 'POST',
                headers: getAuthHeaders(),
                body: JSON.stringify({
                    id: tempId,
                    title: defaultTitle
                })
            });
            if (!response.ok) throw new Error('Failed to create session');
            
            const data = await response.json();
            
            // Add to cache & render
            sessionsCache.unshift(data.session);
            renderSessionsList();
            await selectSession(data.session.id);
            chatInput.focus();
        } catch (error) {
            console.error('Error creating session:', error);
            alert('Failed to start a new chat. Please try again.');
        }
    }

    // --- Rename Session ---
    async function handleRenameSession(sessionId, currentTitle) {
        const newTitle = prompt('Enter a new title for this conversation:', currentTitle);
        if (newTitle === null) return;
        
        const trimmed = newTitle.trim();
        if (!trimmed) {
            alert('Title cannot be empty.');
            return;
        }

        try {
            const response = await fetch(`/sessions/${sessionId}`, {
                method: 'PUT',
                headers: getAuthHeaders(),
                body: JSON.stringify({ title: trimmed })
            });
            
            if (!response.ok) throw new Error('Failed to rename session');
            
            const data = await response.json();
            
            // Update cache
            const index = sessionsCache.findIndex(s => s.id === sessionId);
            if (index !== -1) {
                sessionsCache[index] = data.session;
            }
            
            renderSessionsList();
            
            // If active, update heading
            if (activeSessionId === sessionId) {
                activeSessionTitle.innerText = data.session.title;
            }
        } catch (error) {
            console.error('Error renaming session:', error);
            alert('Failed to rename session. Please try again.');
        }
    }

    // --- Delete Session ---
    async function handleDeleteSession(sessionId) {
        if (!confirm('Are you sure you want to delete this chat session? This will erase all of its messages permanently.')) {
            return;
        }

        try {
            const response = await fetch(`/sessions/${sessionId}`, {
                method: 'DELETE',
                headers: getAuthHeaders()
            });
            if (!response.ok) throw new Error('Failed to delete session');
            
            // Remove from cache
            sessionsCache = sessionsCache.filter(s => s.id !== sessionId);
            renderSessionsList();
            
            // If the deleted session was active, select another one
            if (activeSessionId === sessionId) {
                if (sessionsCache.length > 0) {
                    await selectSession(sessionsCache[0].id);
                } else {
                    activeSessionId = null;
                    localStorage.removeItem('active_session_id');
                    showEmptyState();
                }
            }
        } catch (error) {
            console.error('Error deleting session:', error);
            alert('Failed to delete session.');
        }
    }

    // --- Clear History inside Session ---
    async function handleClearSessionHistory() {
        if (!activeSessionId) return;
        if (!confirm('Clear all messages in this conversation? The chat settings will be preserved.')) {
            return;
        }

        try {
            const response = await fetch(`/clear_history/${activeSessionId}`, {
                method: 'POST',
                headers: getAuthHeaders()
            });
            if (!response.ok) throw new Error('Failed to clear session history');
            
            // Refresh feed
            chatMessages.innerHTML = '';
            showEmptyState();
            appendMessageMarkup('Conversation history has been cleared.', 'system-message');
        } catch (error) {
            console.error('Error clearing session history:', error);
            alert('Failed to clear messages.');
        }
    }

    // --- Chat Form Submission ---
    async function handleChatSubmit(e) {
        e.preventDefault();
        
        const messageText = chatInput.value.trim();
        if (!messageText) return;
        
        // Disable input
        chatInput.disabled = true;
        sendBtn.disabled = true;
        
        // Reset textarea height
        chatInput.value = '';
        chatInput.style.height = 'auto';

        // 1. If there's no active session, create one first
        let currentSessionId = activeSessionId;
        if (!currentSessionId) {
            // Auto-create a session
            const tempId = 'session_' + Date.now();
            // Truncate the message as title
            const newTitle = messageText.length > 30 ? messageText.substring(0, 30) + '...' : messageText;
            
            try {
                const response = await fetch('/sessions', {
                    method: 'POST',
                    headers: getAuthHeaders(),
                    body: JSON.stringify({
                        id: tempId,
                        title: newTitle
                    })
                });
                if (!response.ok) throw new Error('Failed to auto-create session');
                const data = await response.json();
                
                sessionsCache.unshift(data.session);
                currentSessionId = data.session.id;
                activeSessionId = currentSessionId;
                localStorage.setItem('active_session_id', currentSessionId);
                
                // Clear empty state
                chatMessages.innerHTML = '';
                renderSessionsList();
                activeSessionTitle.innerText = data.session.title;
                activeSessionModel.innerText = data.session.model;
            } catch (err) {
                console.error('Failed to auto-create session:', err);
                alert('Could not start conversation session.');
                chatInput.disabled = false;
                sendBtn.disabled = false;
                chatInput.focus();
                return;
            }
        } else {
            // If the chat feed had the welcome message, clear it
            if (chatMessages.querySelector('.empty-state')) {
                chatMessages.innerHTML = '';
            }
        }
        
        // 2. Append User Message
        appendMessageMarkup(messageText, 'user');
        scrollToBottom();
        
        // 3. Show Typing Indicator
        typingIndicator.classList.remove('hidden');
        scrollToBottom();
        
        try {
            // 4. Hit Chat Endpoint
            const response = await fetch('/chat', {
                method: 'POST',
                headers: getAuthHeaders(),
                body: JSON.stringify({
                    session_id: currentSessionId,
                    message: messageText
                })
            });
            
            if (!response.ok) throw new Error('Chat API error');
            
            const data = await response.json();
            
            // Hide indicator
            typingIndicator.classList.add('hidden');
            
            // Append Bot response
            appendMessageMarkup(data.bot_response, 'bot');
            scrollToBottom();
            
            // If this was the first message in the session and the session was named "New Chat",
            // let's update its title to match the message snippet
            const activeSessionObj = sessionsCache.find(s => s.id === currentSessionId);
            if (activeSessionObj && activeSessionObj.title === 'New Chat') {
                const newTitle = messageText.length > 30 ? messageText.substring(0, 30) + '...' : messageText;
                await updateSessionTitleOnServer(currentSessionId, newTitle);
            }
        } catch (error) {
            console.error('Error in chat request:', error);
            typingIndicator.classList.add('hidden');
            appendMessageMarkup('Sorry, I encountered an error generating a response. Please check your settings or try again.', 'bot');
            scrollToBottom();
        } finally {
            chatInput.disabled = false;
            sendBtn.disabled = false;
            chatInput.focus();
        }
    }

    async function updateSessionTitleOnServer(sessionId, newTitle) {
        try {
            const response = await fetch(`/sessions/${sessionId}`, {
                method: 'PUT',
                headers: getAuthHeaders(),
                body: JSON.stringify({ title: newTitle })
            });
            if (response.ok) {
                const data = await response.json();
                const idx = sessionsCache.findIndex(s => s.id === sessionId);
                if (idx !== -1) sessionsCache[idx] = data.session;
                
                renderSessionsList();
                if (activeSessionId === sessionId) {
                    activeSessionTitle.innerText = data.session.title;
                }
            }
        } catch (e) {
            console.error('Failed to update session title:', e);
        }
    }

    // --- Message Markup Append & Rendering ---
    function appendMessageMarkup(text, sender) {
        const messageDiv = document.createElement('div');
        messageDiv.className = `message ${sender}`;
        
        // Avatar element
        const avatarDiv = document.createElement('div');
        if (sender === 'user') {
            avatarDiv.className = 'user-avatar';
            avatarDiv.innerText = '👤';
        } else if (sender === 'bot') {
            avatarDiv.className = 'bot-avatar';
            avatarDiv.innerText = '🤖';
        }
        
        // Content container
        const contentDiv = document.createElement('div');
        contentDiv.className = 'message-content';
        
        if (sender === 'system-message') {
            contentDiv.innerText = text;
            messageDiv.appendChild(contentDiv);
        } else {
            // Render user text directly as text to avoid HTML injects
            if (sender === 'user') {
                contentDiv.innerText = text;
            } else {
                // Parse markdown for Bot response
                contentDiv.innerHTML = renderMarkdown(text);
                // Apply Code Highlighter & Copy buttons
                highlightCodeBlocks(contentDiv);
            }
            
            messageDiv.appendChild(avatarDiv);
            messageDiv.appendChild(contentDiv);
        }
        
        chatMessages.appendChild(messageDiv);
    }

    function scrollToBottom() {
        chatMessages.scrollTop = chatMessages.scrollHeight;
    }

    // --- Markdown Parser Wrapper ---
    function renderMarkdown(text) {
        if (typeof marked !== 'undefined') {
            marked.setOptions({
                breaks: true,
                gfm: true
            });
            return marked.parse(text);
        }
        return escapeHTML(text).replace(/\n/g, '<br>');
    }

    // --- Prism.js Syntax Highlighting & Code Copy Overlay ---
    function highlightCodeBlocks(element) {
        const preBlocks = element.querySelectorAll('pre');
        
        preBlocks.forEach((pre) => {
            // Guard against duplicates
            if (pre.parentNode.classList.contains('code-container')) return;
            
            // Format container: wrap <pre> inside a container
            const container = document.createElement('div');
            container.className = 'code-container';
            pre.parentNode.insertBefore(container, pre);
            container.appendChild(pre);
            
            // Create copy button
            const copyBtn = document.createElement('button');
            copyBtn.type = 'button';
            copyBtn.className = 'copy-code-btn';
            copyBtn.innerText = 'Copy';
            
            copyBtn.addEventListener('click', async () => {
                const codeText = pre.querySelector('code')?.innerText || pre.innerText;
                try {
                    await navigator.clipboard.writeText(codeText);
                    copyBtn.innerText = 'Copied!';
                    copyBtn.classList.add('copied');
                    setTimeout(() => {
                        copyBtn.innerText = 'Copy';
                        copyBtn.classList.remove('copied');
                    }, 2000);
                } catch (err) {
                    console.error('Failed to copy: ', err);
                }
            });
            
            container.appendChild(copyBtn);
            
            // Run highlight
            const codeBlock = pre.querySelector('code');
            if (codeBlock && typeof Prism !== 'undefined') {
                Prism.highlightElement(codeBlock);
            }
        });
    }

    // --- Settings Modal Actions ---
    function openSettingsModal() {
        // Load custom API key
        settingsApiKey.value = getStoredAPIKey();
        
        // Load settings from current active session if any
        if (activeSessionId) {
            const activeSession = sessionsCache.find(s => s.id === activeSessionId);
            if (activeSession) {
                settingsModel.value = activeSession.model || 'gemini-2.5-flash';
                settingsTemperature.value = activeSession.temperature !== undefined ? activeSession.temperature : 1.0;
                tempValLabel.innerText = settingsTemperature.value;
                settingsSystemInstruction.value = activeSession.system_instruction || '';
            }
        } else {
            // Default fallbacks
            settingsModel.value = 'gemini-2.5-flash';
            settingsTemperature.value = 1.0;
            tempValLabel.innerText = '1.0';
            settingsSystemInstruction.value = '';
        }
        
        settingsModal.classList.remove('hidden');
    }

    function closeSettingsModal() {
        settingsModal.classList.add('hidden');
    }

    async function saveSettings() {
        const apiKey = settingsApiKey.value.trim();
        const model = settingsModel.value;
        const temperature = parseFloat(settingsTemperature.value);
        const sysInstruction = settingsSystemInstruction.value.trim();
        
        // 1. Save API Key to localStorage
        if (apiKey) {
            localStorage.setItem('gemini_api_key', apiKey);
        } else {
            localStorage.removeItem('gemini_api_key');
        }
        updateAPIKeyStatus();
        
        // 2. If there's an active session, update its settings in the database
        if (activeSessionId) {
            try {
                const response = await fetch(`/sessions/${activeSessionId}`, {
                    method: 'PUT',
                    headers: getAuthHeaders(),
                    body: JSON.stringify({
                        model: model,
                        temperature: temperature,
                        system_instruction: sysInstruction
                    })
                });
                
                if (!response.ok) throw new Error('Failed to update session settings');
                
                const data = await response.json();
                
                // Update cache
                const index = sessionsCache.findIndex(s => s.id === activeSessionId);
                if (index !== -1) {
                    sessionsCache[index] = data.session;
                }
                
                // Update UI badges
                activeSessionModel.innerText = data.session.model;
            } catch (error) {
                console.error('Error saving settings to backend:', error);
                alert('API Key saved locally, but failed to sync details with the database.');
            }
        }
        
        closeSettingsModal();
    }

    // --- Helpers ---
    function escapeHTML(str) {
        return str
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }
});
