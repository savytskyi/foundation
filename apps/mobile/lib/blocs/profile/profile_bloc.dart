import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_app/blocs/profile/profile_event.dart';
import 'package:flutter_app/blocs/profile/profile_state.dart';
import 'package:flutter_app/repositories/auth_repository.dart';
import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_app/utils/app_logger.dart';

class ProfileBloc extends Bloc<ProfileEvent, ProfileState> {
  final AuthRepository _authRepository;

  /// Counts sign-outs. An answer that was requested before the latest one
  /// belongs to an account that is no longer signed in.
  int _signOuts = 0;

  ProfileBloc({required AuthRepository authRepository})
    : _authRepository = authRepository,
      super(const ProfileInitial()) {
    on<LoadUserProfileEvent>(_onLoadUserProfile);
    on<UpdateUserProfileEvent>(_onUpdateUserProfile);
    on<UploadProfileImageEvent>(_onUploadProfileImage);
    on<DeleteAccountEvent>(_onDeleteAccount);
    on<ResetProfileEvent>((event, emit) {
      _signOuts++;
      emit(const ProfileInitial());
    });
  }

  Future<void> _onLoadUserProfile(
    LoadUserProfileEvent event,
    Emitter<ProfileState> emit,
  ) async {
    final signOuts = _signOuts;
    emit(const ProfileLoading());
    try {
      final user = await _authRepository.getCurrentUser();
      if (signOuts != _signOuts) return;
      if (user != null) {
        emit(ProfileLoaded(user: user));
      } else {
        emit(const ProfileError(message: 'User not found'));
      }
    } catch (e) {
      AppLogger.logError('ProfileBloc._onLoadUserProfile', e);
      if (signOuts != _signOuts) return;
      emit(ProfileError(message: describeError(e)));
    }
  }

  Future<void> _onUpdateUserProfile(
    UpdateUserProfileEvent event,
    Emitter<ProfileState> emit,
  ) async {
    final signOuts = _signOuts;
    final currentState = state;
    if (currentState is ProfileLoaded) {
      emit(ProfileUpdating(user: currentState.user));
    } else {
      emit(const ProfileLoading());
    }

    try {
      final updatedUser = await _authRepository.updateProfile(
        userId: event.userId,
        name: event.name,
        email: event.email,
        bio: event.bio,
        birthdate: event.birthdate,
        password: event.password,
      );
      if (signOuts != _signOuts) return;

      final newEmail = event.email?.trim().toLowerCase() ?? '';
      emit(
        ProfileLoaded(
          user: updatedUser,
          // The address changes only after its owner opens the link.
          emailToConfirm:
              newEmail.isNotEmpty &&
                  newEmail != updatedUser.email?.toLowerCase()
              ? newEmail
              : null,
        ),
      );
    } catch (e) {
      AppLogger.logError('ProfileBloc._onUpdateUserProfile', e);
      if (signOuts != _signOuts) return;
      emit(
        ProfileError(
          message: describeError(e),
          needsPassword: e is ApiException && e.code == 'PASSWORD_REQUIRED',
        ),
      );
      if (currentState is ProfileLoaded) {
        emit(ProfileLoaded(user: currentState.user));
      }
    }
  }

  Future<void> _onUploadProfileImage(
    UploadProfileImageEvent event,
    Emitter<ProfileState> emit,
  ) async {
    final signOuts = _signOuts;
    final currentState = state;
    if (currentState is ProfileLoaded) {
      emit(ProfileImageUploading(user: currentState.user));
    } else {
      emit(const ProfileLoading());
    }

    try {
      final updatedUser = await _authRepository.uploadProfileImage(
        userId: event.userId,
        imageBase64: event.imageBase64,
      );
      if (signOuts != _signOuts) return;

      emit(ProfileLoaded(user: updatedUser));
    } catch (e) {
      AppLogger.logError('ProfileBloc._onUploadProfileImage', e);
      if (signOuts != _signOuts) return;
      emit(ProfileError(message: describeError(e)));
      if (currentState is ProfileLoaded) emit(currentState);
    }
  }

  Future<void> _onDeleteAccount(
    DeleteAccountEvent event,
    Emitter<ProfileState> emit,
  ) async {
    emit(const ProfileDeleting());
    try {
      final storeSubscriptions = await _authRepository.deleteAccount(
        event.userId,
        password: event.password,
      );

      emit(ProfileDeleted(activeStoreSubscriptions: storeSubscriptions));
    } catch (e) {
      AppLogger.logError('ProfileBloc._onDeleteAccount', e);
      emit(ProfileError(message: describeError(e)));
    }
  }
}
