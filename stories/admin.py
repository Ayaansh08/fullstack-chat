from django.contrib import admin, messages
from django.utils import timezone
from django.utils.html import format_html
from stories.models import Story, StoryView


class ActiveStoryFilter(admin.SimpleListFilter):
    title = 'expiry status'
    parameter_name = 'is_expired'

    def lookups(self, request, model_admin):
        return (
            ('active', 'Active (Unexpired)'),
            ('expired', 'Expired (> 24h)'),
        )

    def queryset(self, request, queryset):
        now = timezone.now()
        if self.value() == 'active':
            return queryset.filter(expires_at__gt=now)
        if self.value() == 'expired':
            return queryset.filter(expires_at__lte=now)
        return queryset


@admin.register(Story)
class StoryAdmin(admin.ModelAdmin):
    list_display = ('id', 'user', 'story_type', 'media_preview', 'created_at', 'expires_at', 'is_active_badge')
    list_filter = (ActiveStoryFilter, 'created_at')
    search_fields = ('user__username', 'caption', 'text')
    readonly_fields = ('created_at', 'expires_at')
    actions = ['purge_selected_expired']

    def is_active_badge(self, obj):
        active = obj.expires_at > timezone.now()
        color = '#2B5754' if active else '#FF5B3A'
        label = 'Active' if active else 'Expired'
        return format_html(
            '<span style="background: {}; color: #F2EEE3; padding: 2px 8px; border-radius: 4px; font-size: 11px; font-weight: 600;">{}</span>',
            color, label
        )
    is_active_badge.short_description = "Status"

    def media_preview(self, obj):
        if obj.image:
            return format_html(
                '<img src="{}" style="width: 28px; height: 38px; border-radius: 2px; object-fit: cover;" />',
                obj.image.url
            )
        bg = obj.background_color or '#112B2B'
        preview = (obj.text or '')[:15]
        return format_html(
            '<div style="width: 28px; height: 38px; border-radius: 2px; background: {}; color: #F2EEE3; font-size: 9px; padding: 2px; overflow: hidden;">{}</div>',
            bg, preview
        )
    media_preview.short_description = "Preview"

    def purge_selected_expired(self, request, queryset):
        expired = queryset.filter(expires_at__lte=timezone.now())
        count = expired.count()
        for story in expired:
            story.delete()
        self.message_user(request, f"Successfully purged {count} expired stories.", messages.SUCCESS)
    purge_selected_expired.short_description = "Purge expired stories and image files"


@admin.register(StoryView)
class StoryViewAdmin(admin.ModelAdmin):
    list_display = ('id', 'story', 'viewer', 'viewed_at')
    readonly_fields = ('story', 'viewer', 'viewed_at')
    search_fields = ('viewer__username', 'story__user__username')
