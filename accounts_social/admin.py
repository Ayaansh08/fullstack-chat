from django.contrib import admin
from django.utils.html import format_html
from accounts_social.models import Profile, Friendship


@admin.register(Profile)
class ProfileAdmin(admin.ModelAdmin):
    list_display = ('user', 'avatar_preview', 'display_name', 'status_text', 'last_seen')
    search_fields = ('user__username', 'display_name', 'bio')
    readonly_fields = ('avatar_preview_large',)

    def avatar_preview(self, obj):
        if obj.avatar:
            return format_html(
                '<img src="{}" style="width: 32px; height: 32px; border-radius: 4px; object-fit: cover;" />',
                obj.avatar.url
            )
        initials = (obj.effective_display_name[:2]).upper()
        return format_html(
            '<div style="width: 32px; height: 32px; border-radius: 4px; background: #2B5754; color: #F2EEE3; display: flex; align-items: center; justify-content: center; font-weight: 600; font-size: 11px;">{}</div>',
            initials
        )
    avatar_preview.short_description = "Avatar"

    def avatar_preview_large(self, obj):
        if obj.avatar:
            return format_html(
                '<img src="{}" style="max-width: 160px; max-height: 160px; border-radius: 8px; object-fit: cover;" />',
                obj.avatar.url
            )
        return "No avatar uploaded"
    avatar_preview_large.short_description = "Avatar Preview"


@admin.register(Friendship)
class FriendshipAdmin(admin.ModelAdmin):
    list_display = ('id', 'from_user', 'to_user', 'status', 'created_at')
    list_filter = ('status', 'created_at')
    search_fields = ('from_user__username', 'to_user__username')
    readonly_fields = ('created_at',)
