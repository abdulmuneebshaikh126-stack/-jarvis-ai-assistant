
    recognition.onend = () => {
        isStarting = false;
        isListening = false;
        micButton.setAttribute('aria-pressed', 'false');

        if (!hasFinalResult && !isProcessing && stateBadge.classList.contains('state-listening')) {
            setAssistantState('ready', 'Click the microphone to speak or type a command below.');
        }
    };

    async function toggleMicrophone() {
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

        try {
            if (!microphonePermissionGranted) {
                if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
                    throw new Error('Microphone access is not supported. Please use an updated Chrome browser.');
                }

                setAssistantState('listening', 'Requesting microphone permission...');

                const stream = await navigator.mediaDevices.getUserMedia({
                    audio: true
                });

                stream.getTracks().forEach((track) => track.stop());

                microphonePermissionGranted = true;
            }

            recognition.lang = languageSelect.value || 'en-US';
            isStarting = true;
            manualStop = false;

            setAssistantState('listening', 'Starting JARVIS microphone...');

            recognition.start();

        } catch (err) {
            isStarting = false;
            isListening = false;
            micButton.setAttribute('aria-pressed', 'false');

            let msg = 'Could not access your microphone. Please check your microphone settings.';

            if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
                microphonePermissionGranted = false;
                msg = 'Microphone permission denied. Click the site settings icon beside the Chrome address bar, set Microphone to Allow, and refresh the page.';
            } else if (err.name === 'NotFoundError') {
                msg = 'No microphone was found. Connect a microphone and try again.';
            } else if (err.name === 'NotReadableError') {
                msg = 'Your microphone may be busy in another application. Close other apps using it and try again.';
            } else if (err.name === 'InvalidStateError') {
                msg = 'Microphone session is resetting. Please click the microphone again.';
            } else if (err.message) {
                msg = err.message;
            }

            setAssistantState('error', msg);
            showError(msg);
        }
    }
