from django.urls import path
from platform import views

urlpatterns = [
    path('unread/', views.UnreadCountsView.as_view(), name='platform-unread'),
    path('unread/mark-read/', views.MarkConversationReadView.as_view(), name='platform-mark-read'),
    path('push/', views.PushSettingsView.as_view(), name='platform-push'),
    path('dashboard/', views.DashboardAnalyticsAPIView.as_view(), name='platform-dashboard-api'),
    path('dashboard/export/', views.DashboardCSVExportView.as_view(), name='platform-dashboard-export'),
]
