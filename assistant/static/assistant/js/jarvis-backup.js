(() => {
    'use strict';

    const config = window.JARVIS_CONFIG || {};

    // DOM references
    const micButton = document.getElementById('mic-button');
    const orbStage = document.getElementById('orb-stage');
    const waveform = document.getElementById('waveform');
    const statusText = document.getElementById('status-text');
    const stateBadge = document.getElementById('state-badge');
    const stateLabel = document.getElementById('state-label');
    const userTextEl = document.getElementById('user-text');
    const assistantResponseEl = document.getElementById('assistant-response');
    const languageSelect = document.getElementById('language-select');
    const muteBtn = document.getElementById('mute-btn');
    const muteLabel = document.getElementById('mute-label');
    const muteIconOn = document.getElementById('mute-icon-on');
    const muteIconOff = document.getElementById('mute-icon-off');
    const stopSpeechBtn = document.getElementById('stop-speech-btn');
    const clearChatBtn = document.getElementById('clear-chat-btn');
    const chatMessages = document.getElementById('chat-messages');
    const historyCount = document.getElementById('history-count');
    const commandForm = document.getElementById('text-command-form');
    const commandInput = document.getElementById('command-input');
    const sendBtn = document.getElementById('send-btn');
    const liveDatetime = document.getElementById('live-datetime');
    const connectionDot = document.getElementById('connection-dot');
    const connectionText = document.getElementById('connection-text');
    const errorBanner = document.getElementById('error-banner');
    const errorBannerText = document.getElementById('error-banner-text');
    const errorDismissBtn = document.getElementById('error-dismiss-btn');

    // Runtime state
    let recognition = null;
    let isListening = false;
    let isStarting = false;
    let manualStop = false;
    let hasFinalResult = false;
    let isProcessing = false;
    let isMuted = localStorage.getItem('jarvis_muted') === 'true';
    let availableVoices = [];

    const SpeechRecognitionCtor =
        window.SpeechRecognition || window.webkitSpeechRecognition || null;
    const speechSynthesisSupported = 'speechSynthesis' in window;

    function getCsrfToken() {
        const input = document.querySelector('input[name="csrfmiddlewaretoken"]');
        if (input && input.value) {
            return input.value;
        }
        const match = document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/);
        return match ? decodeURIComponent(match[1]) : '';
    }

    function showError(message) {
        if (!message) return;
        errorBannerText.textContent = message;
        errorBanner.classList.remove('hidden');
    }

    function hideError() {
        errorBanner.classList.add('hidden');
        errorBannerText.textContent = '';
    }

    function setAssistantState(state, statusMessage) {
        const labels = {
            ready: 'Ready',
            listening: 'Listening',
            processing: 'Processing',
            speaking: 'Speaking',
            error: 'Error',
        };

        stateBadge.className = `state-badge state-${state}`;
        stateLabel.textContent = labels[state] || 'Ready';

        orbStage.classList.toggle('is-listening', state === 'listening');
        orbStage.classList.toggle('is-speaking', state === 'speaking');
        waveform.classList.toggle('active', state === 'listening' || state === 'speaking');

        if (statusMessage) {
            statusText.textContent = statusMessage;
        }
    }

    function updateClock() {
        const now = new Date();
        const formatted = now.toLocaleString(undefined, {
            weekday: 'short',
            month: 'short',
            day: 'numeric',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
        });
        liveDatetime.textContent = formatted;
    }

    function formatLocalTimestamps() {
        const timeNodes = document.querySelectorAll('.msg-time[data-iso]');
        timeNodes.forEach((node) => {
            const iso = node.getAttribute('data-iso');
            if (!iso) return;
            const date = new Date(iso);
            if (!Number.isNaN(date.getTime())) {
                node.textContent = date.toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                });
            }
        });
    }

    function scrollChatToBottom() {
        chatMessages.scrollTop = chatMessages.scrollHeight;
    }

    function updateHistoryCounter() {
        const count = chatMessages.querySelectorAll('.message-group[data-history-id]').length;
        historyCount.textContent = `${count} saved`;
    }

    function setConnectionStatus(online, labelOverride) {
        connectionDot.classList.toggle('online', online);
        connectionDot.classList.toggle('offline', !online);
        connectionText.textContent = labelOverride || (online ? 'Online' : 'Offline');
    }

    async function checkBackendHealth() {
        if (!navigator.onLine) {
            setConnectionStatus(false, 'Offline');
            return;
        }
        if (!config.healthUrl) {
            setConnectionStatus(true, 'Online');
            return;
        }
        try {
            const response = await fetch(config.healthUrl, { method: 'GET' });
            if (response.ok) {
                setConnectionStatus(true, 'Online');
            } else {
                setConnectionStatus(false, 'Server Error');
            }
        } catch {
            setConnectionStatus(false, 'Server Offline');
        }
    }

    function refreshMuteUI() {
        muteBtn.setAttribute('aria-pressed', String(isMuted));
        muteBtn.classList.toggle('is-muted', isMuted);
        muteIconOn.classList.toggle('hidden', isMuted);
        muteIconOff.classList.toggle('hidden', !isMuted);
        muteLabel.textContent = isMuted ? 'Muted' : 'Unmuted';
    }

    function loadVoices() {
        if (!speechSynthesisSupported) return;
        availableVoices = window.speechSynthesis.getVoices() || [];
    }

    function selectVoiceForText(text) {
        if (!availableVoices.length) {
            availableVoices = window.speechSynthesis.getVoices() || [];
        }
        if (!availableVoices.length) return null;

        const containsUrduScript = /[\u0600-\u06FF]/.test(text);
        if (containsUrduScript) {
            return (
                availableVoices.find((v) => v.lang.toLowerCase().startsWith('ur')) ||
                availableVoices[0]
            );
        }

        return (
            availableVoices.find((v) => v.lang === 'en-US' && v.localService) ||
            availableVoices.find((v) => v.lang.toLowerCase().startsWith('en-us')) ||
            availableVoices.find((v) => v.lang.toLowerCase().startsWith('en')) ||
            availableVoices[0]
        );
    }

    function stopSpeaking() {
        if (!speechSynthesisSupported) return;
        window.speechSynthesis.cancel();
        stopSpeechBtn.disabled = true;
        if (!isListening && !isProcessing) {
            setAssistantState('ready', 'Voice playback stopped. Ready for your next command.');
        }
    }

    function speakText(text) {
        if (!speechSynthesisSupported || isMuted || !text) {
            stopSpeechBtn.disabled = true;
            if (!isListening && !isProcessing) {
                setAssistantState('ready', 'Response ready.');
            }
            return;
        }

        try {
            window.speechSynthesis.cancel();

            const utterance = new SpeechSynthesisUtterance(text);
            const selectedVoice = selectVoiceForText(text);
            if (selectedVoice) {
                utterance.voice = selectedVoice;
                utterance.lang = selectedVoice.lang;
            } else {
                utterance.lang = 'en-US';
            }

            utterance.rate = 1.02;
            utterance.pitch = 1.0;

            utterance.onstart = () => {
                stopSpeechBtn.disabled = false;
                setAssistantState('speaking', 'JARVIS is speaking...');
            };

            utterance.onend = () => {
                stopSpeechBtn.disabled = true;
                if (!isListening && !isProcessing) {
                    setAssistantState('ready', 'Click the microphone or type a command.');
                }
            };

            utterance.onerror = () => {
                stopSpeechBtn.disabled = true;
                if (!isListening && !isProcessing) {
                    setAssistantState('ready', 'Response displayed (speech audio unavailable).');
                }
            };

            stopSpeechBtn.disabled = false;
            window.speechSynthesis.speak(utterance);
        } catch {
            stopSpeechBtn.disabled = true;
            setAssistantState('ready', 'Response displayed (speech playback unavailable).');
        }
    }

    function appendMessageToLog(entry, action) {
        const group = document.createElement('div');
        group.className = 'message-group';
        if (entry.id) {
            group.setAttribute('data-history-id', String(entry.id));
        }

        const timeLabel = entry.created_at
            ? new Date(entry.created_at).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
              })
            : new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

        // User bubble
        const userBubble = document.createElement('div');
        userBubble.className = 'msg-bubble msg-user';
        const userHeader = document.createElement('div');
        userHeader.className = 'msg-header';
        const userSender = document.createElement('span');
        userSender.className = 'msg-sender';
        userSender.textContent = 'You';
        const userTime = document.createElement('span');
        userTime.className = 'msg-time';
        userTime.textContent = timeLabel;
        userHeader.append(userSender, userTime);

        const userBody = document.createElement('p');
        userBody.className = 'msg-body';
        userBody.textContent = entry.user_message;
        userBubble.append(userHeader, userBody);

        // Assistant bubble
        const botBubble = document.createElement('div');
        botBubble.className = 'msg-bubble msg-assistant';
        const botHeader = document.createElement('div');
        botHeader.className = 'msg-header';
        const botSender = document.createElement('span');
        botSender.className = 'msg-sender';
        botSender.textContent = 'JARVIS';
        const botTime = document.createElement('span');
        botTime.className = 'msg-time';
        botTime.textContent = timeLabel;
        botHeader.append(botSender, botTime);

        const botBody = document.createElement('p');
        botBody.className = 'msg-body';
        botBody.textContent = entry.assistant_response;
        botBubble.append(botHeader, botBody);

        if (action && action.url && /^https?:\/\//i.test(action.url)) {
            const actionLink = document.createElement('a');
            actionLink.className = 'msg-action-link';
            actionLink.href = action.url;
            actionLink.target = '_blank';
            actionLink.rel = 'noopener noreferrer';
            actionLink.textContent = action.label || 'Open Link';
            botBubble.appendChild(actionLink);
        }

        group.append(userBubble, botBubble);
        chatMessages.appendChild(group);
        updateHistoryCounter();
        scrollChatToBottom();
    }

    function executeAction(action) {
        if (!action || typeof action !== 'object') return;
        if (action.type === 'open_url' && action.url && /^https?:\/\//i.test(action.url)) {
            const opened = window.open(action.url, '_blank', 'noopener,noreferrer');
            if (!opened) {
                showError('Pop-up was blocked by your browser. Click the link inside JARVIS\'s reply to open it.');
            }
        }
    }

    async function sendCommand(rawMessage) {
        const message = (rawMessage || '').trim();
        if (!message || isProcessing) return;

        isProcessing = true;
        sendBtn.disabled = true;
        hideError();

        userTextEl.textContent = message;
        userTextEl.classList.remove('muted');
        setAssistantState('processing', 'JARVIS is processing your request...');

        let timezone = '';
        try {
            timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
        } catch {
            timezone = '';
        }

        try {
            const response = await fetch(config.processUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-CSRFToken': getCsrfToken(),
                },
                body: JSON.stringify({
                    message,
                    language: languageSelect.value,
                    timezone,
                }),
            });

            const data = await response.json();
            if (!response.ok || !data.ok) {
                throw new Error(data.error || 'Failed to process your request.');
            }

            const entry = data.entry;
            assistantResponseEl.textContent = entry.assistant_response;
            assistantResponseEl.classList.remove('muted');

            appendMessageToLog(entry, data.action);
            executeAction(data.action);
            speakText(entry.assistant_response);
            setConnectionStatus(true, 'Online');
        } catch (err) {
            const errMsg = err && err.message ? err.message : 'Unable to reach JARVIS backend.';
            setAssistantState('error', errMsg);
            showError(errMsg);
            assistantResponseEl.textContent = 'Command could not be completed. Please try again.';
        } finally {
            isProcessing = false;
            sendBtn.disabled = false;
        }
    }

    function setupSpeechRecognition() {
        if (!SpeechRecognitionCtor) {
            micButton.disabled = true;
            micButton.title = 'Speech recognition is not supported in this browser.';
            setAssistantState('ready', 'Voice recognition unavailable in this browser. Use text input below.');
            showError('Your browser does not support the Web Speech API. Please use Chrome or Edge for voice, or type your commands below.');
            return;
        }

        recognition = new SpeechRecognitionCtor();
        recognition.continuous = false;
        recognition.interimResults = true;
        recognition.maxAlternatives = 1;
        recognition.lang = languageSelect.value || 'en-US';

        recognition.onstart = () => {
            isStarting = false;
            isListening = true;
            hasFinalResult = false;
            manualStop = false;
            micButton.setAttribute('aria-pressed', 'true');
            hideError();
            setAssistantState('listening', 'Listening... Speak clearly now.');
        };

        recognition.onresult = (event) => {
            let interimTranscript = '';
            let finalTranscript = '';

            for (let i = event.resultIndex; i < event.results.length; i += 1) {
                const result = event.results[i];
                const text = result[0] ? result[0].transcript : '';
                if (result.isFinal) {
                    finalTranscript += text;
                } else {
                    interimTranscript += text;
                }
            }

            const preview = (finalTranscript || interimTranscript).trim();
            if (preview) {
                userTextEl.textContent = preview;
                userTextEl.classList.remove('muted');
            }

            if (finalTranscript.trim()) {
                hasFinalResult = true;
                try {
                    recognition.stop();
                } catch {
                    // Recognition may already be ending cleanly
                }
                sendCommand(finalTranscript.trim());
            }
        };

        recognition.onerror = (event) => {
            isStarting = false;
            isListening = false;
            micButton.setAttribute('aria-pressed', 'false');

            const code = event && event.error ? event.error : 'unknown';

            if (code === 'aborted' && manualStop) {
                setAssistantState('ready', 'Listening stopped. Click microphone to try again.');
                return;
            }

            let humanMessage = '';
            switch (code) {
                case 'not-allowed':
                case 'service-not-allowed':
                    humanMessage =
                        'Microphone permission was denied. Allow microphone access in your browser address bar, or type your command below.';
                    break;
                case 'no-speech':
                    humanMessage =
                        'No speech was detected. Please speak closer to your microphone and try again.';
                    break;
                case 'audio-capture':
                    humanMessage =
                        'No microphone device was found. Check your microphone connection or use text input.';
                    break;
                case 'network':
                    humanMessage =
                        'Browser speech recognition service could not connect (network error or blocked by browser privacy settings). Text commands still work normally.';
                    break;
                case 'language-not-supported':
                    humanMessage =
                        'Selected speech language is not supported by this browser. Switched back to English (US).';
                    languageSelect.value = 'en-US';
                    recognition.lang = 'en-US';
                    break;
                case 'aborted':
                    humanMessage = 'Voice capture was interrupted. Click the microphone to try again.';
                    break;
                default:
                    humanMessage = `Microphone error (${code}). Please try again or use text input below.`;
            }

            setAssistantState('error', humanMessage);
            showError(humanMessage);
        };

        recognition.onend = () => {
            isStarting = false;
            isListening = false;
            micButton.setAttribute('aria-pressed', 'false');

            if (!hasFinalResult && !isProcessing && stateBadge.classList.contains('state-listening')) {
                setAssistantState('ready', 'Click the microphone to speak or type a command below.');
            }
        };
    }

    function toggleMicrophone() {
        if (!recognition) {
            showError('Voice recognition is unavailable in this browser. Please type your command below.');
            commandInput.focus();
            return;
        }

        const isLocalHost = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
        if (!window.isSecureContext && !isLocalHost) {
            const msg = 'Microphone access requires HTTPS or localhost. Please open the app via http://127.0.0.1:8000 or http://localhost:8000.';
            setAssistantState('error', msg);
            showError(msg);
            return;
        }

        if (isListening || isStarting) {
            manualStop = true;
            try {
                recognition.stop();
            } catch {
                isStarting = false;
                isListening = false;
                setAssistantState('ready', 'Listening stopped.');
            }
            return;
        }

        if (isProcessing) {
            return;
        }

        if (speechSynthesisSupported && window.speechSynthesis.speaking) {
            window.speechSynthesis.cancel();
            stopSpeechBtn.disabled = true;
        }

        hideError();
        recognition.lang = languageSelect.value || 'en-US';
        isStarting = true;
        setAssistantState('listening', 'Initializing microphone...');

        try {
            recognition.start();
        } catch (err) {
            isStarting = false;
            isListening = false;
            const msg =
                err && err.name === 'InvalidStateError'
                    ? 'Microphone session was resetting. Please click once more.'
                    : 'Could not start microphone recognition. Check browser permissions or use text input.';
            setAssistantState('error', msg);
            showError(msg);
        }
    }

    async function handleClearChat() {
        if (!config.clearUrl) return;
        clearChatBtn.disabled = true;
        hideError();

        try {
            const response = await fetch(config.clearUrl, {
                method: 'POST',
                headers: {
                    'X-CSRFToken': getCsrfToken(),
                },
            });
            const data = await response.json();
            if (!response.ok || !data.ok) {
                throw new Error(data.error || 'Could not clear chat history.');
            }

            const existingGroups = chatMessages.querySelectorAll('.message-group[data-history-id]');
            existingGroups.forEach((node) => node.remove());

            updateHistoryCounter();
            userTextEl.textContent = 'Waiting for voice or text input...';
            userTextEl.classList.add('muted');
            assistantResponseEl.textContent = 'Chat history cleared. JARVIS is ready.';
            assistantResponseEl.classList.add('muted');
            setAssistantState('ready', 'Chat history cleared.');
        } catch (err) {
            showError(err && err.message ? err.message : 'Failed to clear chat history.');
        } finally {
            clearChatBtn.disabled = false;
        }
    }

    // Event bindings
    micButton.addEventListener('click', toggleMicrophone);

    languageSelect.addEventListener('change', () => {
        if (recognition) {
            recognition.lang = languageSelect.value;
        }
    });

    muteBtn.addEventListener('click', () => {
        isMuted = !isMuted;
        localStorage.setItem('jarvis_muted', String(isMuted));
        refreshMuteUI();
        if (isMuted) {
            stopSpeaking();
        }
    });

    stopSpeechBtn.addEventListener('click', stopSpeaking);

    clearChatBtn.addEventListener('click', handleClearChat);

    errorDismissBtn.addEventListener('click', hideError);

    commandForm.addEventListener('submit', (event) => {
        event.preventDefault();
        const text = commandInput.value.trim();
        if (!text) return;
        commandInput.value = '';
        sendCommand(text);
    });

    document.querySelectorAll('.chip-btn').forEach((chip) => {
        chip.addEventListener('click', () => {
            const cmd = chip.getAttribute('data-command');
            if (cmd) {
                sendCommand(cmd);
            }
        });
    });

    window.addEventListener('online', checkBackendHealth);
    window.addEventListener('offline', () => setConnectionStatus(false, 'Offline'));

    if (speechSynthesisSupported) {
        loadVoices();
        if (typeof window.speechSynthesis.onvoiceschanged !== 'undefined') {
            window.speechSynthesis.onvoiceschanged = loadVoices;
        }
    }

    // Initialization
    updateClock();
    setInterval(updateClock, 1000);
    formatLocalTimestamps();
    updateHistoryCounter();
    scrollChatToBottom();
    refreshMuteUI();
    setupSpeechRecognition();
    checkBackendHealth();
})();
