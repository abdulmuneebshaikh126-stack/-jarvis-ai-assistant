from django.contrib import admin
from .models import ChatHistory


@admin.register(ChatHistory)
class ChatHistoryAdmin(admin.ModelAdmin):
    list_display = ('id', 'short_user_message', 'short_assistant_response', 'created_at')
    list_filter = ('created_at',)
    search_fields = ('user_message', 'assistant_response')
    readonly_fields = ('created_at',)

    @admin.display(description='User Message')
    def short_user_message(self, obj):
        return obj.user_message[:60]

    @admin.display(description='Assistant Response')
    def short_assistant_response(self, obj):
        return obj.assistant_response[:60]
