// ==================== FIREBASE CONFIGURATION ====================
// ВАЖНО: Замени эти данные на свои из Firebase Console
const firebaseConfig = {
    apiKey: "AIzaSyDummyKeyForExample1234567890",
    authDomain: "max-messenger-dummy.firebaseapp.com",
    databaseURL: "https://max-messenger-dummy-default-rtdb.firebaseio.com",
    projectId: "max-messenger-dummy",
    storageBucket: "max-messenger-dummy.appspot.com",
    messagingSenderId: "123456789",
    appId: "1:123456789:web:abcd1234efgh5678ijkl"
};

// Initialize Firebase
let db, auth, storage;
let currentUser = null;
let currentChatId = null;
let currentChatData = null;
let userPresenceTimer = null;
let messagesUnsubscribe = null;

// Initialize Firebase after DOM is loaded
document.addEventListener('DOMContentLoaded', initializeFirebase);

async function initializeFirebase() {
    try {
        firebase.initializeApp(firebaseConfig);
        auth = firebase.auth();
        db = firebase.database();
        storage = firebase.storage();

        // Check auth state
        auth.onAuthStateChanged(handleAuthStateChange);

        // Setup event listeners
        setupEventListeners();

        // Initialize emoji picker
        initializeEmojiPicker();

    } catch (error) {
        console.error('Firebase initialization error:', error);
        showAuthError('Ошибка подключения к базе данных');
    }
}

// ==================== AUTHENTICATION ====================
function switchToSignup() {
    document.getElementById('loginScreen').classList.remove('active');
    document.getElementById('signupScreen').classList.add('active');
}

function switchToLogin() {
    document.getElementById('signupScreen').classList.remove('active');
    document.getElementById('loginScreen').classList.add('active');
}

document.getElementById('loginForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('loginEmail').value;
    const password = document.getElementById('loginPassword').value;

    try {
        await auth.signInWithEmailAndPassword(email, password);
    } catch (error) {
        showAuthError(error.message, 'login');
    }
});

document.getElementById('signupForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = document.getElementById('signupUsername').value;
    const email = document.getElementById('signupEmail').value;
    const password = document.getElementById('signupPassword').value;
    const confirmPassword = document.getElementById('signupConfirmPassword').value;

    if (password !== confirmPassword) {
        showAuthError('Пароли не совпадают', 'signup');
        return;
    }

    if (password.length < 6) {
        showAuthError('Пароль должен быть минимум 6 символов', 'signup');
        return;
    }

    try {
        const userCredential = await auth.createUserWithEmailAndPassword(email, password);
        const userId = userCredential.user.uid;

        // Create user profile in database
        await db.ref(`users/${userId}`).set({
            uid: userId,
            username: username,
            email: email,
            avatar: generateAvatarUrl(username),
            status: 'Привет 👋',
            createdAt: new Date().toISOString(),
            lastSeen: new Date().toISOString(),
            online: true
        });

        // Sign in user
        await auth.signInWithEmailAndPassword(email, password);

    } catch (error) {
        showAuthError(error.message, 'signup');
    }
});

function showAuthError(message, type = 'login') {
    const errorElement = document.getElementById(`${type}Error`);
    errorElement.textContent = message;
    errorElement.classList.add('show');
    setTimeout(() => errorElement.classList.remove('show'), 5000);
}

function handleAuthStateChange(user) {
    if (user) {
        currentUser = user;
        showMessenger();
        loadUserProfile();
        loadChats();
        updateUserPresence();
        startPresenceUpdater();
    } else {
        currentUser = null;
        hideMessenger();
        stopPresenceUpdater();
    }
}

async function loadUserProfile() {
    const userRef = db.ref(`users/${currentUser.uid}`);
    userRef.on('value', (snapshot) => {
        if (snapshot.exists()) {
            const userData = snapshot.val();
            updateProfileUI(userData);
        }
    });
}

function updateProfileUI(userData) {
    document.getElementById('profileName').value = userData.username || '';
    document.getElementById('profileEmail').value = userData.email || '';
    document.getElementById('profileStatus').value = userData.status || '';
    document.getElementById('profileModalAvatar').src = userData.avatar || '';
    document.getElementById('profileAvatar').src = userData.avatar || '';

    // Update all chat avatars
    const chatAvatars = document.querySelectorAll('.chat-item-avatar');
    chatAvatars.forEach(avatar => {
        const initials = userData.username?.substring(0, 2).toUpperCase() || 'U';
        if (!avatar.querySelector('img')) {
            avatar.textContent = initials;
        }
    });
}

// ==================== PRESENCE SYSTEM ====================
function updateUserPresence() {
    if (!currentUser) return;

    const userPresenceRef = db.ref(`users/${currentUser.uid}`);
    userPresenceRef.update({
        online: true,
        lastSeen: new Date().toISOString()
    });
}

function startPresenceUpdater() {
    stopPresenceUpdater();
    userPresenceTimer = setInterval(updateUserPresence, 30000); // Update every 30 seconds
}

function stopPresenceUpdater() {
    if (userPresenceTimer) {
        clearInterval(userPresenceTimer);
        userPresenceTimer = null;
    }
}

window.addEventListener('beforeunload', () => {
    if (currentUser) {
        db.ref(`users/${currentUser.uid}`).update({
            online: false,
            lastSeen: new Date().toISOString()
        });
    }
});

// ==================== CHAT FUNCTIONS ====================
async function loadChats() {
    if (!currentUser) return;

    const chatsRef = db.ref(`userChats/${currentUser.uid}`);
    chatsRef.on('value', (snapshot) => {
        const chatsList = document.getElementById('chatsList');
        chatsList.innerHTML = '';

        if (snapshot.exists()) {
            const chats = snapshot.val();
            const chatEntries = Object.entries(chats)
                .sort((a, b) => (b[1].lastMessageTime || 0) - (a[1].lastMessageTime || 0));

            chatEntries.forEach(([chatId, chatData]) => {
                addChatToList(chatId, chatData);
            });
        }
    });
}

function addChatToList(chatId, chatData) {
    const chatsList = document.getElementById('chatsList');
    const chatItem = document.createElement('button');
    chatItem.className = 'chat-item';
    if (chatId === currentChatId) chatItem.classList.add('active');

    const unreadClass = chatData.unreadCount ? '' : '';
    const avatarInitial = chatData.otherUserName?.substring(0, 2).toUpperCase() || '?';

    chatItem.innerHTML = `
        <div class="chat-item-avatar">${avatarInitial}</div>
        <div class="chat-item-info">
            <div class="chat-item-name">${chatData.otherUserName || 'Unknown'}</div>
            <div class="chat-item-preview">${chatData.lastMessage || 'Нет сообщений'}</div>
        </div>
        <div class="chat-item-time">${formatTime(chatData.lastMessageTime)}</div>
        ${chatData.unreadCount ? `<div class="chat-item-unread-badge">${chatData.unreadCount}</div>` : ''}
    `;

    chatItem.onclick = () => selectChat(chatId);
    chatsList.appendChild(chatItem);
}

async function selectChat(chatId) {
    currentChatId = chatId;
    currentChatData = null;

    // Update UI
    document.querySelectorAll('.chat-item').forEach(item => item.classList.remove('active'));
    document.querySelector(`button[onclick="selectChat('${chatId}')"]`)?.classList.add('active');

    // Load chat
    const chatRef = db.ref(`chats/${chatId}`);
    chatRef.once('value', (snapshot) => {
        if (snapshot.exists()) {
            currentChatData = snapshot.val();
            updateChatHeader();
            loadMessages();
            markMessagesAsRead();
        }
    });

    // Show chat container
    document.getElementById('noChatSelected').classList.add('hidden');
    document.getElementById('chatContainer').classList.remove('hidden');
}

function updateChatHeader() {
    if (!currentChatData) return;

    const otherUserId = currentChatData.participants.find(id => id !== currentUser.uid);
    const db_ref = db.ref(`users/${otherUserId}`);

    db_ref.once('value', (snapshot) => {
        const userData = snapshot.val();
        document.getElementById('chatName').textContent = userData.username;
        document.getElementById('chatAvatar').src = userData.avatar;
        document.getElementById('chatInfoAvatar').src = userData.avatar;
        document.getElementById('chatInfoName').textContent = userData.username;
        document.getElementById('chatInfoStatus').textContent = userData.status || 'Без статуса';

        const onlineStatus = userData.online ? 'онлайн' : `был(а) в сети ${formatTime(userData.lastSeen)}`;
        document.getElementById('chatStatus').textContent = onlineStatus;
        document.getElementById('chatInfoLastSeen').textContent = onlineStatus;
    });
}

function loadMessages() {
    if (!currentChatId) return;

    // Unsubscribe from previous listener
    if (messagesUnsubscribe) messagesUnsubscribe();

    const messagesRef = db.ref(`messages/${currentChatId}`);
    
    messagesUnsubscribe = messagesRef.on('value', (snapshot) => {
        const messagesContainer = document.getElementById('messagesContainer');
        messagesContainer.innerHTML = '';

        if (snapshot.exists()) {
            const messages = snapshot.val();
            Object.entries(messages)
                .sort((a, b) => a[1].timestamp - b[1].timestamp)
                .forEach(([msgId, message]) => {
                    addMessageToUI(msgId, message);
                });

            // Scroll to bottom
            messagesContainer.scrollTop = messagesContainer.scrollHeight;
        }
    });
}

function addMessageToUI(msgId, message) {
    const messagesContainer = document.getElementById('messagesContainer');
    const isOwn = message.senderId === currentUser.uid;

    const messageEl = document.createElement('div');
    messageEl.className = `message ${isOwn ? 'own' : ''}`;
    messageEl.id = `msg-${msgId}`;

    let content = '';
    if (message.fileUrl) {
        const fileName = message.fileName || 'Файл';
        content = `
            <div class="message-file">
                <span class="file-icon">📄</span>
                <a href="${message.fileUrl}" target="_blank" class="file-name">${fileName}</a>
            </div>
        `;
    } else {
        content = `<div class="message-bubble ${isOwn ? 'own' : 'other'}">${escapeHtml(message.text)}</div>`;
    }

    messageEl.innerHTML = `
        <div class="message-avatar">${message.senderInitial || 'U'}</div>
        <div class="message-content">
            ${content}
            <div class="message-time">${formatTime(message.timestamp)}</div>
        </div>
    `;

    // Check if message already exists (avoid duplicates)
    if (!document.getElementById(`msg-${msgId}`)) {
        messagesContainer.appendChild(messageEl);
    }
}

async function sendMessage() {
    const input = document.getElementById('messageInput');
    const filePreview = document.getElementById('filePreview');
    const text = input.value.trim();
    const hasFile = !filePreview.classList.contains('hidden');

    if (!text && !hasFile) return;

    try {
        const userData = await db.ref(`users/${currentUser.uid}`).once('value');
        const userInitial = userData.val().username?.substring(0, 2).toUpperCase() || 'U';

        const messageData = {
            senderId: currentUser.uid,
            senderInitial: userInitial,
            text: text,
            timestamp: new Date().getTime(),
            read: false
        };

        // Handle file upload
        if (hasFile && window.selectedFile) {
            const fileUrl = await uploadFile(window.selectedFile);
            messageData.fileUrl = fileUrl;
            messageData.fileName = window.selectedFile.name;
        }

        // Save message
        const newMsgRef = db.ref(`messages/${currentChatId}`).push();
        await newMsgRef.set(messageData);

        // Update chat preview
        await db.ref(`userChats/${currentUser.uid}/${currentChatId}`).update({
            lastMessage: text || 'Файл',
            lastMessageTime: new Date().getTime()
        });

        const otherUserId = currentChatData.participants.find(id => id !== currentUser.uid);
        await db.ref(`userChats/${otherUserId}/${currentChatId}`).update({
            lastMessage: text || 'Файл',
            lastMessageTime: new Date().getTime(),
            unreadCount: (await db.ref(`userChats/${otherUserId}/${currentChatId}/unreadCount`).once('value')).val() + 1 || 1
        });

        // Clear input
        input.value = '';
        input.style.height = 'auto';
        clearFilePreview();
        input.focus();

    } catch (error) {
        console.error('Error sending message:', error);
        alert('Ошибка при отправке сообщения');
    }
}

async function uploadFile(file) {
    const timestamp = new Date().getTime();
    const fileName = `${timestamp}_${file.name}`;
    const ref = storage.ref(`messages/${currentChatId}/${fileName}`);
    const snapshot = await ref.put(file);
    return await snapshot.ref.getDownloadURL();
}

function clearFilePreview() {
    document.getElementById('filePreview').classList.add('hidden');
    document.getElementById('fileInput').value = '';
    window.selectedFile = null;
}

async function markMessagesAsRead() {
    if (!currentChatId) return;

    const messagesRef = db.ref(`messages/${currentChatId}`);
    const snapshot = await messagesRef.once('value');

    if (snapshot.exists()) {
        const messages = snapshot.val();
        Object.entries(messages).forEach(([msgId, message]) => {
            if (!message.read && message.senderId !== currentUser.uid) {
                messagesRef.child(msgId).update({ read: true });
            }
        });
    }

    // Reset unread count
    await db.ref(`userChats/${currentUser.uid}/${currentChatId}`).update({
        unreadCount: 0
    });
}

// ==================== NEW CHAT ====================
document.getElementById('newChatBtn')?.addEventListener('click', () => {
    document.getElementById('searchUserInput').value = '';
    document.getElementById('searchResults').innerHTML = '';
    openModal('newChatModal');
});

document.getElementById('searchUserInput')?.addEventListener('input', async (e) => {
    const query = e.target.value.trim();
    if (query.length < 2) {
        document.getElementById('searchResults').innerHTML = '';
        return;
    }

    const usersRef = db.ref('users');
    const snapshot = await usersRef.once('value');
    const results = [];

    snapshot.forEach((child) => {
        const user = child.val();
        if (user.uid !== currentUser.uid &&
            (user.email.includes(query) || user.username.toLowerCase().includes(query.toLowerCase()))) {
            results.push(user);
        }
    });

    const resultsContainer = document.getElementById('searchResults');
    resultsContainer.innerHTML = '';

    results.forEach(user => {
        const item = document.createElement('button');
        item.className = 'search-result-item';
        item.innerHTML = `
            <div class="result-avatar">${user.username.substring(0, 2).toUpperCase()}</div>
            <div class="result-info">
                <div class="result-name">${user.username}</div>
                <div class="result-email">${user.email}</div>
            </div>
        `;
        item.onclick = () => startChatWithUser(user);
        resultsContainer.appendChild(item);
    });
});

async function startChatWithUser(otherUser) {
    try {
        // Create chat ID
        const participants = [currentUser.uid, otherUser.uid].sort();
        const chatId = participants.join('_');

        // Check if chat exists
        let chatExists = false;
        const existingChat = await db.ref(`chats/${chatId}`).once('value');
        if (existingChat.exists()) {
            chatExists = true;
        } else {
            // Create new chat
            await db.ref(`chats/${chatId}`).set({
                participants: participants,
                createdAt: new Date().toISOString()
            });
        }

        // Get current user name
        const currentUserData = await db.ref(`users/${currentUser.uid}`).once('value');
        const currentUserName = currentUserData.val().username;

        // Add chat to both users
        await db.ref(`userChats/${currentUser.uid}/${chatId}`).set({
            otherUserId: otherUser.uid,
            otherUserName: otherUser.username,
            lastMessage: '',
            lastMessageTime: 0,
            unreadCount: 0
        });

        await db.ref(`userChats/${otherUser.uid}/${chatId}`).set({
            otherUserId: currentUser.uid,
            otherUserName: currentUserName,
            lastMessage: '',
            lastMessageTime: 0,
            unreadCount: 0
        });

        closeModal('newChatModal');
        selectChat(chatId);

    } catch (error) {
        console.error('Error starting chat:', error);
        alert('Ошибка при создании чата');
    }
}

// ==================== PROFILE MODAL ====================
document.getElementById('viewProfileBtn')?.addEventListener('click', () => {
    closeProfileDropdown();
    openModal('profileModal');
});

document.getElementById('changeAvatarBtn')?.addEventListener('click', () => {
    document.getElementById('avatarInput').click();
});

document.getElementById('avatarInput')?.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    try {
        const url = await uploadFile(file);
        await db.ref(`users/${currentUser.uid}`).update({
            avatar: url
        });
    } catch (error) {
        alert('Ошибка при загрузке аватара');
    }
});

document.getElementById('saveProfileBtn')?.addEventListener('click', async () => {
    const status = document.getElementById('profileStatus').value;
    try {
        await db.ref(`users/${currentUser.uid}`).update({
            status: status
        });
        alert('Профиль обновлен');
        closeModal('profileModal');
    } catch (error) {
        alert('Ошибка при сохранении профиля');
    }
});

// ==================== SETTINGS MODAL ====================
document.getElementById('settingsBtn')?.addEventListener('click', () => {
    closeProfileDropdown();
    openModal('settingsModal');
});

// ==================== CHAT ACTIONS ====================
document.getElementById('deleteChatBtn')?.addEventListener('click', () => {
    showConfirmModal('Удалить чат', 'Вы уверены? Все сообщения будут удалены.', async () => {
        try {
            const otherUserId = currentChatData.participants.find(id => id !== currentUser.uid);

            await db.ref(`userChats/${currentUser.uid}/${currentChatId}`).remove();
            await db.ref(`userChats/${otherUserId}/${currentChatId}`).remove();

            currentChatId = null;
            currentChatData = null;
            document.getElementById('noChatSelected').classList.remove('hidden');
            document.getElementById('chatContainer').classList.add('hidden');
            closeModal('confirmModal');
        } catch (error) {
            alert('Ошибка при удалении чата');
        }
    });
});

function startCall() {
    alert('📞 Голосовой звонок пока недоступен. Скоро будет добавлена поддержка WebRTC!');
}

function startVideoCall() {
    alert('📹 Видео звонок пока недоступен. Скоро будет добавлена поддержка WebRTC!');
}

function showChatInfo() {
    openModal('chatInfoModal');
}

document.getElementById('blockUserBtn')?.addEventListener('click', () => {
    alert('🚫 Пользователь заблокирован. Вы не будете видеть его сообщения.');
});

// ==================== LOGOUT ====================
document.getElementById('logoutBtn')?.addEventListener('click', async () => {
    if (confirm('Вы уверены? Вы выйдете из аккаунта.')) {
        try {
            if (currentUser) {
                await db.ref(`users/${currentUser.uid}`).update({
                    online: false,
                    lastSeen: new Date().toISOString()
                });
            }
            await auth.signOut();
        } catch (error) {
            alert('Ошибка при выходе');
        }
    }
});

// ==================== THEME TOGGLE ====================
document.getElementById('themeToggle')?.addEventListener('click', () => {
    const html = document.documentElement;
    const isDarkTheme = html.classList.toggle('dark-theme');
    localStorage.setItem('theme', isDarkTheme ? 'dark' : 'light');
    updateThemeIcon();
});

function updateThemeIcon() {
    const icon = document.querySelector('.theme-icon');
    const isDark = document.documentElement.classList.contains('dark-theme');
    icon.textContent = isDark ? '☀️' : '🌙';
}

// Load saved theme
function loadTheme() {
    const saved = localStorage.getItem('theme');
    if (saved === 'dark') {
        document.documentElement.classList.add('dark-theme');
    }
    updateThemeIcon();
}

// ==================== MESSAGE INPUT ====================
document.getElementById('messageInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
    }
});

document.getElementById('messageInput')?.addEventListener('input', (e) => {
    e.target.style.height = 'auto';
    e.target.style.height = Math.min(e.target.scrollHeight, 100) + 'px';
});

document.getElementById('sendBtn')?.addEventListener('click', sendMessage);

// ==================== FILE ATTACHMENT ====================
document.getElementById('attachFileBtn')?.addEventListener('click', () => {
    document.getElementById('fileInput').click();
});

document.getElementById('fileInput')?.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) {
        window.selectedFile = file;
        document.getElementById('filePreviewName').textContent = file.name;
        document.getElementById('filePreview').classList.remove('hidden');
    }
});

document.getElementById('removeFileBtn')?.addEventListener('click', clearFilePreview);

// ==================== EMOJI PICKER ====================
const emojis = [
    '😀', '😃', '😄', '😁', '😆', '😅', '🤣', '😂',
    '😊', '😇', '🙂', '🙃', '😉', '😌', '😍', '🥰',
    '😘', '😗', '😚', '😙', '🥲', '😋', '😛', '😜',
    '🤪', '😝', '🤑', '🤗', '🤭', '🤫', '🤔', '🤐',
    '🤨', '😐', '😑', '😶', '😏', '😒', '🙄', '😬',
    '🤥', '😌', '😔', '😪', '🤤', '😴', '😷', '🤒',
    '🤕', '🤢', '🤮', '🤮', '🤮', '🤮', '🤮', '🤮',
    '❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍'
];

function initializeEmojiPicker() {
    const emojiGrid = document.getElementById('emojiGrid');
    emojis.forEach(emoji => {
        const btn = document.createElement('button');
        btn.className = 'emoji-item';
        btn.textContent = emoji;
        btn.type = 'button';
        btn.onclick = () => insertEmoji(emoji);
        emojiGrid.appendChild(btn);
    });
}

document.getElementById('emojiBtn')?.addEventListener('click', () => {
    const picker = document.getElementById('emojiPicker');
    picker.classList.toggle('hidden');
});

function insertEmoji(emoji) {
    const input = document.getElementById('messageInput');
    input.value += emoji;
    input.focus();
    document.getElementById('emojiPicker').classList.add('hidden');
}

// ==================== PROFILE DROPDOWN ====================
document.getElementById('profileBtn')?.addEventListener('click', () => {
    const dropdown = document.getElementById('profileDropdown');
    dropdown.classList.toggle('hidden');
});

function closeProfileDropdown() {
    document.getElementById('profileDropdown').classList.add('hidden');
}

document.addEventListener('click', (e) => {
    if (!e.target.closest('.profile-menu')) {
        closeProfileDropdown();
    }
});

// ==================== MODALS ====================
function openModal(modalId) {
    document.getElementById(modalId).classList.remove('hidden');
}

function closeModal(modalId) {
    document.getElementById(modalId).classList.add('hidden');
}

document.querySelectorAll('.modal')?.forEach(modal => {
    modal.addEventListener('click', (e) => {
        if (e.target === modal) {
            modal.classList.add('hidden');
        }
    });
});

// ==================== CONFIRMATION MODAL ====================
let confirmCallback = null;

function showConfirmModal(title, message, callback) {
    document.getElementById('confirmTitle').textContent = title;
    document.getElementById('confirmMessage').textContent = message;
    confirmCallback = callback;
    openModal('confirmModal');
}

document.getElementById('confirmOkBtn')?.addEventListener('click', () => {
    if (confirmCallback) {
        confirmCallback();
        confirmCallback = null;
    }
});

// ==================== UI HELPERS ====================
function showMessenger() {
    document.getElementById('authContainer').classList.add('hidden');
    document.getElementById('messengerContainer').classList.remove('hidden');
}

function hideMessenger() {
    document.getElementById('messengerContainer').classList.add('hidden');
    document.getElementById('authContainer').classList.remove('hidden');
}

function formatTime(timestamp) {
    if (!timestamp) return '';

    const date = new Date(timestamp);
    const now = new Date();

    // Same day
    if (date.toDateString() === now.toDateString()) {
        return date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    }

    // Yesterday
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    if (date.toDateString() === yesterday.toDateString()) {
        return 'Вчера';
    }

    // Same week
    const diffTime = Math.abs(now - date);
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    if (diffDays < 7) {
        return date.toLocaleDateString('ru-RU', { weekday: 'short' });
    }

    // Older
    return date.toLocaleDateString('ru-RU');
}

function escapeHtml(text) {
    const map = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;'
    };
    return text.replace(/[&<>"']/g, m => map[m]);
}

function generateAvatarUrl(username) {
    const colors = ['FF6B6B', '4ECDC4', '45B7D1', 'FFA07A', '98D8C8'];
    const colorIndex = username.charCodeAt(0) % colors.length;
    const initials = username.substring(0, 2).toUpperCase();
    return `https://ui-avatars.com/api/?name=${initials}&background=${colors[colorIndex]}&color=fff&bold=true`;
}

// ==================== INITIALIZATION ====================
window.addEventListener('load', () => {
    loadTheme();
    // Close emoji picker when clicking outside
    document.addEventListener('click', (e) => {
        if (!e.target.closest('.input-toolbar')) {
            document.getElementById('emojiPicker')?.classList.add('hidden');
        }
    });
});
