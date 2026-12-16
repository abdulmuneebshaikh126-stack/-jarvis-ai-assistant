"""Django views for the JARVIS AI Voice Assistant."""

import json

from django.http import JsonResponse
from django.shortcuts import render
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_GET, require_POST

from .models import ChatHistory
from .services import is_ai_configured, process_command


MAX_MESSAGE_LENGTH = 1000


def _serialize_chat(entry: ChatHistory) -> dict:
    """Convert a ChatHistory model instance into a JSON-serializable dict."""
    return {
        'id': entry.id,
        'user_message': entry.user_message,
        'assistant_response': entry.assistant_response,
        'created_at': entry.created_at.isoformat(),
    }


@ensure_csrf_cookie
def home(request):
    """Render the main JARVIS dashboard with recent chat history."""
    history = ChatHistory.objects.all()[:100]
    context = {
        'chat_history': history,
        'ai_configured': is_ai_configured(),
    }
    return render(request, 'assistant/home.html', context)


@require_POST
def process_message(request):
    """Validate an incoming user message, execute command/AI logic, and persist chat."""
    try:
        payload = json.loads(request.body.decode('utf-8'))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return JsonResponse(
            {'ok': False, 'error': 'Invalid JSON request payload.'},
            status=400,
        )

    if not isinstance(payload, dict):
        return JsonResponse(
            {'ok': False, 'error': 'JSON body must be an object.'},
            status=400,
        )

    raw_message = payload.get('message', '')
    if not isinstance(raw_message, str) or not raw_message.strip():
        return JsonResponse(
            {'ok': False, 'error': 'Please provide a non-empty message.'},
            status=400,
        )

    message = raw_message.strip()
    if len(message) > MAX_MESSAGE_LENGTH:
        return JsonResponse(
            {
                'ok': False,
                'error': f'Message is too long (maximum {MAX_MESSAGE_LENGTH} characters).',
            },
            status=400,
        )

    language = payload.get('language', 'en-US')
    if not isinstance(language, str):
        language = 'en-US'

    tz_name = payload.get('timezone')
    if not isinstance(tz_name, str):
        tz_name = None

    result = process_command(message, language=language, tz_name=tz_name)

    entry = ChatHistory.objects.create(
        user_message=message,
        assistant_response=result['response'],
    )

    return JsonResponse(
        {
            'ok': True,
            'entry': _serialize_chat(entry),
            'action': result.get('action'),
            'source': result.get('source', 'local'),
        }
    )


@require_GET
def get_history(request):
    """Return saved chat history entries as JSON."""
    entries = ChatHistory.objects.all()[:100]
    return JsonResponse(
        {
            'ok': True,
            'history': [_serialize_chat(item) for item in entries],
        }
    )


@require_POST
def clear_history(request):
    """Clear all persisted ChatHistory rows."""
    deleted_count, _ = ChatHistory.objects.all().delete()
    return JsonResponse(
        {
            'ok': True,
            'deleted_count': deleted_count,
        }
    )


@require_GET
def health_check(request):
    """Simple backend readiness endpoint for the UI status indicator."""
    return JsonResponse(
        {
            'ok': True,
            'status': 'online',
            'ai_configured': is_ai_configured(),
        }
    )