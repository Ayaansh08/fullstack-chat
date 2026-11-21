from django.contrib import admin
from django.urls import path, include
from django.contrib.auth import views as auth_views

urlpatterns = [

    path('admin/', admin.site.urls),

    path('api/v1/accounts/', include('accounts_social.urls')),

    path('api/v1/stories/', include('stories.urls')),

    path('api/v1/e2ee/', include('e2ee.urls')),

    path('', include('core.urls')),

    path('login/', auth_views.LoginView.as_view(), name='login'),
     
    path('logout/', auth_views.LogoutView.as_view(next_page='/'),
         name='logout')

]
