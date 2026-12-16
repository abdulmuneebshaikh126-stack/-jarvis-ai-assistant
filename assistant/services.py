"""Smart command processing and optional external AI integration for JARVIS."""

import ast
from datetime import datetime
import json
import operator
import os
import random
import re
import urllib.error
import urllib.parse
import urllib.request
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


JOKES = [
    "Why do programmers prefer dark mode? Because light attracts bugs.",
    "Why did the Python developer need glasses? Because they could not C sharp.",
    "How many programmers does it take to change a light bulb? None, that is a hardware problem.",
    "A SQL query walks into a bar, walks up to two tables, and asks: May I join you?",
    "I told my computer I needed a break, and now it will not stop sending me Kit-Kat ads.",
    "Debugging is like being the detective in a crime movie where you are also the culprit.",
]

SITE_SHORTCUTS = {
    'google': ('Google', 'https://www.google.com'),
    'گوگل': ('Google', 'https://www.google.com'),
    'youtube': ('YouTube', 'https://www.youtube.com'),
    'یوٹیوب': ('YouTube', 'https://www.youtube.com'),
    'facebook': ('Facebook', 'https://www.facebook.com'),
    'فیس بک': ('Facebook', 'https://www.facebook.com'),
    'github': ('GitHub', 'https://github.com'),
    'wikipedia': ('Wikipedia', 'https://www.wikipedia.org'),
    'gmail': ('Gmail', 'https://mail.google.com'),
}

SAFE_OPERATORS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.FloorDiv: operator.floordiv,
    ast.Mod: operator.mod,
    ast.Pow: operator.pow,
}

SAFE_UNARY_OPERATORS = {
    ast.UAdd: operator.pos,
    ast.USub: operator.neg,
}


def is_ai_configured() -> bool:
    """Return True if an optional external AI API key is configured in env."""
    return bool(os.environ.get('OPENAI_API_KEY') or os.environ.get('GEMINI_API_KEY'))


def _get_current_datetime(tz_name: str | None) -> datetime:
    """Return current datetime in the requested IANA timezone or local OS time."""
    if tz_name:
        try:
            return datetime.now(ZoneInfo(tz_name))
        except (ZoneInfoNotFoundError, ValueError):
            pass
    return datetime.now().astimezone()


def _eval_math_node(node):
    """Safely evaluate a basic arithmetic AST node without using eval()."""
    if isinstance(node, ast.Expression):
        return _eval_math_node(node.body)
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
        if isinstance(node.value, bool):
            raise ValueError('Booleans are not numbers.')
        return node.value
    if isinstance(node, ast.UnaryOp) and type(node.op) in SAFE_UNARY_OPERATORS:
        return SAFE_UNARY_OPERATORS[type(node.op)](_eval_math_node(node.operand))
    if isinstance(node, ast.BinOp) and type(node.op) in SAFE_OPERATORS:
        left = _eval_math_node(node.left)
        right = _eval_math_node(node.right)
        if isinstance(node.op, ast.Pow) and abs(right) > 100:
            raise ValueError('Exponent too large.')
        return SAFE_OPERATORS[type(node.op)](left, right)
    raise ValueError('Unsupported expression.')


def _try_calculate(text: str) -> str | None:
    """Detect and evaluate simple arithmetic expressions from natural language."""
    normalized = text.lower().strip()
    replacements = [
        (r'\bplus\b', '+'),
        (r'\badd\b', '+'),
        (r'\bminus\b', '-'),
        (r'\bsubtract\b', '-'),
        (r'\btimes\b', '*'),
        (r'\bmultiplied by\b', '*'),
        (r'\bmultiply\b', '*'),
        (r'\bdivided by\b', '/'),
        (r'\bdivide\b', '/'),
        (r'\bx\b', '*'),
    ]
    cleaned = re.sub(
        r'^(?:calculate|compute|evaluate|solve|what is|what\'s)\s+',
        '',
        normalized,
    ).rstrip('?.! ')
    for pattern, symbol in replacements:
        cleaned = re.sub(pattern, f' {symbol} ', cleaned)

    if not re.fullmatch(r'[\d\s+\-*/().%]+', cleaned):
        return None
    if not any(ch.isdigit() for ch in cleaned) or not any(op in cleaned for op in '+-*/%'):
        return None

    try:
        tree = ast.parse(cleaned, mode='eval')
        result = _eval_math_node(tree)
    except (SyntaxError, ValueError, ZeroDivisionError, OverflowError):
        return None

    if isinstance(result, float) and result.is_integer():
        result = int(result)
    elif isinstance(result, float):
        result = round(result, 6)
    return f'The result of {cleaned.strip()} is {result}.'


def _query_external_ai(message: str) -> str | None:
    """Query OpenAI or Gemini REST API if an API key is configured in env vars."""
    gemini_key = os.environ.get('GEMINI_API_KEY', '').strip()
    if gemini_key:
        model = os.environ.get('GEMINI_MODEL', 'gemini-2.5-flash')
        url = (
            f'https://generativelanguage.googleapis.com/v1beta/models/'
            f'{urllib.parse.quote(model)}:generateContent?key={urllib.parse.quote(gemini_key)}'
        )
        payload = {
            'systemInstruction': {
                'parts': [
                    {
                        'text': (
                            'You are JARVIS, a concise, helpful, polite AI voice assistant. '
                            'Keep responses clear and under 3 sentences for voice playback.'
                        )
                    }
                ]
            },
            'contents': [{'parts': [{'text': message}]}],
        }
        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode('utf-8'),
            headers={'Content-Type': 'application/json'},
            method='POST',
        )
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                data = json.loads(resp.read().decode('utf-8'))
            candidates = data.get('candidates') or []
            parts = candidates[0].get('content', {}).get('parts', []) if candidates else []
            text = ''.join(p.get('text', '') for p in parts).strip()
            if text:
                return text
        except (urllib.error.URLError, TimeoutError, KeyError, IndexError, ValueError):
            return None

    openai_key = os.environ.get('OPENAI_API_KEY', '').strip()
    if openai_key:
        model = os.environ.get('OPENAI_MODEL', 'gpt-4o-mini')
        payload = {
            'model': model,
            'messages': [
                {
                    'role': 'system',
                    'content': (
                        'You are JARVIS, a concise, helpful, polite AI voice assistant. '
                        'Keep responses clear and under 3 sentences for voice playback.'
                    ),
                },
                {'role': 'user', 'content': message},
            ],
            'max_tokens': 180,
        }
        req = urllib.request.Request(
            'https://api.openai.com/v1/chat/completions',
            data=json.dumps(payload).encode('utf-8'),
            headers={
                'Content-Type': 'application/json',
                'Authorization': f'Bearer {openai_key}',
            },
            method='POST',
        )
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                data = json.loads(resp.read().decode('utf-8'))
            choices = data.get('choices') or []
            text = choices[0].get('message', {}).get('content', '').strip() if choices else ''
            if text:
                return text
        except (urllib.error.URLError, TimeoutError, KeyError, IndexError, ValueError):
            return None

    return None


def process_command(message: str, language: str = 'en-US', tz_name: str | None = None) -> dict:
    """Process a user voice/text message and return a structured JARVIS response."""
    raw = message.strip()
    lower = raw.lower()
    clean = re.sub(r'[?!.,]+$', '', lower).strip()
    now = _get_current_datetime(tz_name)

    # 1. Greetings & identity
    if re.search(r'\b(assalam[\s-]*o[\s-]*alaikum|assalamualaikum|salam)\b', clean) or 'السلام علیکم' in raw:
        return {
            'response': 'Wa Alaikum Assalam! I am JARVIS, your intelligent assistant. All systems are online. How may I assist you?',
            'action': None,
            'source': 'local',
        }

    if re.fullmatch(r'(hi|hello|hey|hey jarvis|hello jarvis|hi jarvis|greetings)', clean):
        return {
            'response': 'Hello! I am JARVIS, online and at your service. What would you like me to do?',
            'action': None,
            'source': 'local',
        }

    if any(phrase in clean for phrase in ('good morning', 'good afternoon', 'good evening')):
        hour = now.hour
        period = 'morning' if hour < 12 else ('afternoon' if hour < 17 else 'evening')
        return {
            'response': f'Good {period}! JARVIS systems are operational. How can I help you today?',
            'action': None,
            'source': 'local',
        }

    if any(phrase in clean for phrase in ('who are you', 'what is your name', 'introduce yourself', 'tum kaun ho', 'آپ کون ہیں')):
        return {
            'response': 'I am JARVIS, Just A Rather Very Intelligent System, built with Django and browser speech technologies to assist you.',
            'action': None,
            'source': 'local',
        }

    if any(phrase in clean for phrase in ('how are you', 'kya haal hai', 'کیسے ہو')):
        return {
            'response': 'All systems are running at peak efficiency, thank you for asking! How can I assist you?',
            'action': None,
            'source': 'local',
        }

    if any(phrase in clean for phrase in ('thank you', 'thanks', 'shukriya', 'شکریہ')):
        return {
            'response': 'You are very welcome! Let me know whenever you need anything else.',
            'action': None,
            'source': 'local',
        }

    if re.fullmatch(r'(bye|goodbye|see you|khuda hafiz|allah hafiz)', clean):
        return {
            'response': 'Goodbye! JARVIS standing by whenever you need assistance.',
            'action': None,
            'source': 'local',
        }

    # 2. Help command
    if clean in ('help', 'commands', 'show commands', 'what can you do', 'مدد') or 'help me' in clean:
        return {
            'response': (
                'Here is what I can do: ask for the current time or date, '
                'open Google, YouTube, Facebook, GitHub, or Wikipedia, '
                'search Google or YouTube for any topic, solve math expressions like 25 * 4, '
                'tell a joke, or clear our chat history.'
            ),
            'action': None,
            'source': 'local',
        }

    # 3. Clear chat via command
    if clean in ('clear chat', 'clear history', 'delete chat', 'reset chat'):
        return {
            'response': 'Use the Clear Chat button in the header to erase the saved conversation history.',
            'action': {'type': 'hint_clear'},
            'source': 'local',
        }

    # 4. System status
    if any(phrase in clean for phrase in ('system status', 'are you online', 'status check')):
        ai_note = 'External AI is connected.' if is_ai_configured() else 'Running in local smart-command mode.'
        return {
            'response': f'JARVIS core is online and responsive. {ai_note}',
            'action': None,
            'source': 'local',
        }

    # 5. Time & Date
    if (
        any(phrase in clean for phrase in ('what time', 'current time', 'tell me the time', 'time is it', 'waqt kya', 'kitne baje'))
        or clean == 'time'
        or 'وقت' in raw
    ):
        formatted_time = now.strftime('%I:%M %p').lstrip('0')
        return {
            'response': f'The current time is {formatted_time}.',
            'action': None,
            'source': 'local',
        }

    if (
        any(phrase in clean for phrase in ("today's date", 'todays date', 'what is the date', 'current date', 'what day is it', 'aaj ki tareekh'))
        or clean in ('date', 'today')
        or 'تاریخ' in raw
    ):
        formatted_date = now.strftime('%A, %B %d, %Y')
        return {
            'response': f"Today's date is {formatted_date}.",
            'action': None,
            'source': 'local',
        }

    # 6. Search commands (Google / YouTube)
    clean_raw = re.sub(r'[?!.,]+$', '', raw).strip()
    yt_match = re.match(
        r'^(?:search\s+youtube\s+(?:for\s+)?|youtube\s+search\s+|play\s+)(.+?)(?:\s+on\s+youtube)?$',
        clean_raw,
        re.IGNORECASE,
    )
    if yt_match and ('youtube' in clean or clean.startswith('play ')):
        query = yt_match.group(1).strip()
        if query and query.lower() != 'youtube':
            url = f'https://www.youtube.com/results?search_query={urllib.parse.quote_plus(query)}'
            return {
                'response': f'Searching YouTube for "{query}".',
                'action': {'type': 'open_url', 'url': url, 'label': f'YouTube search: {query}'},
                'source': 'local',
            }

    google_match = re.match(
        r'^(?:search\s+(?:google\s+)?(?:for\s+)?|google\s+)(.+)$',
        clean_raw,
        re.IGNORECASE,
    )
    if google_match:
        query = google_match.group(1).strip()
        if query and query.lower() not in ('google', 'for'):
            url = f'https://www.google.com/search?q={urllib.parse.quote_plus(query)}'
            return {
                'response': f'Searching Google for "{query}".',
                'action': {'type': 'open_url', 'url': url, 'label': f'Google search: {query}'},
                'source': 'local',
            }

    # 7. Open websites safely
    if any(word in clean for word in ('open', 'launch', 'go to')) or 'کھولو' in raw:
        for key, (label, url) in SITE_SHORTCUTS.items():
            if key in lower or key in raw:
                return {
                    'response': f'Opening {label} in a new tab.',
                    'action': {'type': 'open_url', 'url': url, 'label': f'Open {label}'},
                    'source': 'local',
                }

    # 8. Tell a joke
    if any(phrase in clean for phrase in ('joke', 'make me laugh', 'funny', 'لطیفہ')):
        return {
            'response': random.choice(JOKES),
            'action': None,
            'source': 'local',
        }

    # 9. Quick math evaluation
    math_reply = _try_calculate(raw)
    if math_reply:
        return {
            'response': math_reply,
            'action': None,
            'source': 'local',
        }

    # 10. Optional external AI (only when env key is set)
    ai_reply = _query_external_ai(raw)
    if ai_reply:
        return {
            'response': ai_reply,
            'action': None,
            'source': 'ai',
        }

    # 11. Graceful local fallback with direct Google search action
    search_url = f'https://www.google.com/search?q={urllib.parse.quote_plus(raw)}'
    return {
        'response': (
            f'I heard "{raw}". I am currently running in offline smart-command mode without an external AI key, '
            'so I have prepared a Google search link for you, or say "help" to see all built-in commands.'
        ),
        'action': {'type': 'suggest_url', 'url': search_url, 'label': f'Search Google for "{raw[:40]}"'},
        'source': 'local',
    }
