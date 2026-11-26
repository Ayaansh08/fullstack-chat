from django.contrib import admin
from django.urls import path, include
from django.contrib.auth import views as auth_views
from django.views.generic import TemplateView
from django.conf import settings
from platform.views import StaffDashboardView

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/v1/accounts/', include('accounts_social.urls')),
    path('api/v1/stories/', include('stories.urls')),
    path('api/v1/e2ee/', include('e2ee.urls')),
    path('api/v1/platform/', include('platform.urls')),
    path('dashboard/', StaffDashboardView.as_view(), name='dashboard'),
    path('sw.js', TemplateView.as_view(template_name='sw.js', content_type='application/javascript'), name='sw-js'),
    path('', include('core.urls')),
    path('login/', auth_views.LoginView.as_view(), name='login'),
    path('logout/', auth_views.LogoutView.as_view(next_page='/'), name='logout'),
]

if settings.DEBUG:
    urlpatterns += [
        path('ui/kitchen-sink/', TemplateView.as_view(template_name='kitchen_sink.html'), name='ui-kitchen-sink'),
    ]
