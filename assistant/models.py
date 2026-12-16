from django.db import models


class ChatHistory(models.Model):
    """Stores user prompts and JARVIS responses with creation timestamps."""

    user_message = models.TextField()
    assistant_response = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at', 'id']
        verbose_name_plural = 'Chat Histories'

    def __str__(self):
        return self.user_message[:50]
