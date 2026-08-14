from django.urls import path

from . import views

urlpatterns = [
    path("auth/login/", views.login_view),
    path("auth/logout/", views.logout_view),
    path("auth/change-password/", views.change_password_view),
    path("auth/refresh/", views.refresh_view),
    path("auth/me/", views.me_view),
    path("auth/register/", views.register_view),
    path("auth/users/", views.list_users_view),
    path("auth/users/<int:user_id>/", views.manage_user_view),
]
