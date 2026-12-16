# J.A.R.V.I.S. — AI Voice Assistant (Django)

A futuristic Django-based AI Voice Assistant featuring Web Speech API voice recognition, SpeechSynthesis spoken responses, smart local commands, and persistent SQLite chat history.

## Running Locally (PowerShell)

```powershell
cd C:\Users\Itc\Desktop\voice-assistant
.\venv\Scripts\python.exe manage.py migrate
.\venv\Scripts\python.exe manage.py runserver
```

Then open `http://127.0.0.1:8000` in **Google Chrome** or **Microsoft Edge**.

## Optional External AI Configuration

JARVIS works completely offline/locally using built-in smart commands without any API key.  
To optionally enable AI responses for general questions, set one of these environment variables before starting the server:

### Google Gemini
```powershell
$env:GEMINI_API_KEY="your-api-key-here"
.\venv\Scripts\python.exe manage.py runserver
```

### OpenAI
```powershell
$env:OPENAI_API_KEY="your-api-key-here"
.\venv\Scripts\python.exe manage.py runserver
```
