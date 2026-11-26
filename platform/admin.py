from django.contrib import admin
from django.utils.html import format_html
from platform.models import PushSubscription, ConversationReadState, ActivityEvent


@admin.register(PushSubscription)
class PushSubscriptionAdmin(admin.ModelAdmin):
    list_display = ('user', 'endpoint_snippet', 'created_at')
    readonly_fields = ('user', 'endpoint', 'p256dh', 'auth', 'created_at')
    search_fields = ('user__username', 'endpoint')

    def endpoint_snippet(self, obj):
        return obj.endpoint[:60] + ('...' if len(obj.endpoint) > 60 else '')
    endpoint_snippet.short_description = "Endpoint"

    def has_add_permission(self, request):
        return False


@admin.register(ConversationReadState)
class ConversationReadStateAdmin(admin.ModelAdmin):
    list_display = ('user', 'partner', 'last_read_message')
    search_fields = ('user__username', 'partner__username')
    readonly_fields = ('user', 'partner', 'last_read_message')


@admin.register(ActivityEvent)
class ActivityEventAdmin(admin.ModelAdmin):
    list_display = ('user', 'event_type', 'timestamp')
    list_filter = ('event_type', 'timestamp')
    search_fields = ('user__username',)
    readonly_fields = ('user', 'event_type', 'timestamp')
