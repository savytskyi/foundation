import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_app/utils/navigation.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/blocs/profile/profile_bloc.dart';
import 'package:flutter_app/blocs/profile/profile_event.dart';
import 'package:flutter_app/blocs/profile/profile_state.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_app/utils/app_logger.dart';
import 'package:flutter_app/utils/validators.dart';
import 'package:flutter_app/widgets/common/custom_app_bar.dart'
    show CustomAppBar;
import 'package:flutter_app/widgets/common/custom_button.dart';
import 'package:flutter_app/widgets/common/custom_textfield.dart'
    show CustomTextField;
import 'package:flutter_app/widgets/common/user_avatar.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:image_picker/image_picker.dart';
import 'package:intl/intl.dart';

enum _PendingProfileAction { none, saveProfile, uploadPhoto }

class EditProfileScreen extends StatefulWidget {
  const EditProfileScreen({super.key});

  @override
  State<EditProfileScreen> createState() => _EditProfileScreenState();
}

class _EditProfileScreenState extends State<EditProfileScreen> {
  final _formKey = GlobalKey<FormState>();
  final _nameController = TextEditingController();
  final _bioController = TextEditingController();
  final _emailController = TextEditingController();
  final _imagePicker = ImagePicker();
  DateTime? _selectedBirthdate;
  _PendingProfileAction _pendingProfileAction = _PendingProfileAction.none;

  @override
  void initState() {
    super.initState();
    // Initialize form with current user data
    final authState = context.read<AuthBloc>().state;
    if (authState is AuthAuthenticated) {
      final user = authState.user;
      _nameController.text = user.name;
      _bioController.text = user.bio ?? '';
      _emailController.text = user.email ?? '';
      _selectedBirthdate = user.birthdate;
    }
  }

  @override
  void dispose() {
    _nameController.dispose();
    _bioController.dispose();
    _emailController.dispose();
    super.dispose();
  }

  Future<void> _selectBirthdate() async {
    final picked = await showDatePicker(
      context: context,
      initialDate:
          _selectedBirthdate ??
          DateTime.now().subtract(const Duration(days: 365 * 18)),
      firstDate: DateTime(1900),
      lastDate: DateTime.now(),
    );

    if (picked != null && mounted) {
      setState(() {
        _selectedBirthdate = picked;
      });
    }
  }

  Future<String?> _askForPassword() async {
    final controller = TextEditingController();
    final password = await showDialog<String>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Confirm with your password'),
        content: CustomTextField(
          controller: controller,
          label: 'Password',
          obscureText: true,
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('Cancel'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(context, controller.text),
            child: const Text('Continue'),
          ),
        ],
      ),
    );
    // The field is still on screen while the dialog closes.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      Future.delayed(kThemeAnimationDuration, controller.dispose);
    });
    return password == null || password.isEmpty ? null : password;
  }

  Future<void> _saveWithPassword() async {
    final password = await _askForPassword();
    if (password != null && mounted) await _saveProfile(password: password);
  }

  Future<void> _saveProfile({String? password}) async {
    if (!_formKey.currentState!.validate()) {
      return;
    }

    // Use ProfileBloc to update the profile
    final authState = context.read<AuthBloc>().state;
    if (authState is AuthAuthenticated) {
      setState(() {
        _pendingProfileAction = _PendingProfileAction.saveProfile;
      });
      context.read<ProfileBloc>().add(
        UpdateUserProfileEvent(
          userId: authState.user.id,
          name: _nameController.text.trim(),
          email: _emailController.text.trim().isEmpty
              ? null
              : _emailController.text.trim(),
          bio: _bioController.text.trim(),
          birthdate: _selectedBirthdate,
          password: password,
        ),
      );
    }
  }

  Future<void> _pickAndUploadProfileImage() async {
    final authState = context.read<AuthBloc>().state;
    if (authState is! AuthAuthenticated) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Please sign in to update your photo')),
      );
      return;
    }

    try {
      final pickedImage = await _imagePicker.pickImage(
        source: ImageSource.gallery,
        maxWidth: 1024,
        maxHeight: 1024,
        imageQuality: 85,
      );

      if (!mounted || pickedImage == null) {
        return;
      }

      final imageBase64 = base64Encode(await pickedImage.readAsBytes());
      if (!mounted) {
        return;
      }

      setState(() {
        _pendingProfileAction = _PendingProfileAction.uploadPhoto;
      });
      context.read<ProfileBloc>().add(
        UploadProfileImageEvent(
          userId: authState.user.id,
          imageBase64: imageBase64,
        ),
      );
    } catch (e, stackTrace) {
      AppLogger.logError(
        'EditProfileScreen._pickAndUploadProfileImage',
        e,
        stackTrace,
      );
      if (!mounted) {
        return;
      }
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('Failed to select profile photo: ${describeError(e)}'),
          backgroundColor: Theme.of(context).colorScheme.error,
        ),
      );
    }
  }

  User? _currentUser(ProfileState profileState, AuthState authState) {
    if (profileState is ProfileLoaded) {
      return profileState.user;
    }
    if (profileState is ProfileUpdating) {
      return profileState.user;
    }
    if (profileState is ProfileImageUploading) {
      return profileState.user;
    }
    if (authState is AuthAuthenticated) {
      return authState.user;
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    return BlocConsumer<ProfileBloc, ProfileState>(
      listener: (context, state) {
        if (state is ProfileLoaded &&
            _pendingProfileAction != _PendingProfileAction.none) {
          final completedAction = _pendingProfileAction;
          setState(() {
            _pendingProfileAction = _PendingProfileAction.none;
          });
          context.read<AuthBloc>().add(const RefreshCurrentUserEvent());

          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(
                completedAction == _PendingProfileAction.uploadPhoto
                    ? 'Profile photo updated successfully'
                    : state.emailToConfirm != null
                    ? 'Profile saved. Open the link we sent to '
                          '${state.emailToConfirm} to confirm the new address.'
                    : 'Profile updated successfully',
              ),
            ),
          );

          if (completedAction == _PendingProfileAction.saveProfile) {
            goBack(context);
          }
        } else if (state is ProfileError) {
          setState(() {
            _pendingProfileAction = _PendingProfileAction.none;
          });
          if (state.needsPassword) {
            _saveWithPassword();
            return;
          }
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text('Failed to update profile: ${state.message}'),
              backgroundColor: Theme.of(context).colorScheme.error,
            ),
          );
        }
      },
      builder: (context, profileState) {
        final isSavingProfile =
            _pendingProfileAction == _PendingProfileAction.saveProfile ||
            profileState is ProfileUpdating;
        final isUploadingImage =
            _pendingProfileAction == _PendingProfileAction.uploadPhoto ||
            profileState is ProfileImageUploading;
        final isBusy =
            isSavingProfile ||
            isUploadingImage ||
            profileState is ProfileLoading;

        return Scaffold(
          appBar: CustomAppBar(
            title: 'Edit Profile',
            actions: [
              TextButton(
                onPressed: isBusy ? null : () => _saveProfile(),
                child: isSavingProfile
                    ? const SizedBox(
                        width: 20,
                        height: 20,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Text('Save'),
              ),
            ],
          ),
          body: Form(
            key: _formKey,
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  BlocBuilder<AuthBloc, AuthState>(
                    builder: (context, authState) {
                      final user = _currentUser(profileState, authState);
                      return Center(
                        child: Column(
                          children: [
                            Stack(
                              children: [
                                UserAvatar(
                                  name: user?.name,
                                  photoUrl: user?.profilePhotoUrl,
                                  radius: 60,
                                  textStyle: const TextStyle(fontSize: 48),
                                ),
                                if (isUploadingImage)
                                  const Positioned.fill(
                                    child: DecoratedBox(
                                      decoration: BoxDecoration(
                                        color: Colors.black45,
                                        shape: BoxShape.circle,
                                      ),
                                      child: Center(
                                        child: CircularProgressIndicator(),
                                      ),
                                    ),
                                  ),
                                Positioned(
                                  bottom: 0,
                                  right: 0,
                                  child: CircleAvatar(
                                    radius: 20,
                                    backgroundColor: Theme.of(
                                      context,
                                    ).colorScheme.primary,
                                    child: IconButton(
                                      tooltip: 'Change profile photo',
                                      icon: const Icon(
                                        Icons.camera_alt,
                                        size: 20,
                                      ),
                                      color: Colors.white,
                                      onPressed: isBusy
                                          ? null
                                          : _pickAndUploadProfileImage,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 8),
                            TextButton.icon(
                              onPressed: isBusy
                                  ? null
                                  : _pickAndUploadProfileImage,
                              icon: const Icon(Icons.photo_library),
                              label: Text(
                                isUploadingImage
                                    ? 'Uploading photo...'
                                    : 'Change photo',
                              ),
                            ),
                          ],
                        ),
                      );
                    },
                  ),
                  const SizedBox(height: 32),

                  // Basic Information
                  Text(
                    'Basic Information',
                    style: Theme.of(context).textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                  const SizedBox(height: 16),

                  CustomTextField(
                    controller: _nameController,
                    label: 'Full Name',
                    validator: (value) {
                      if (value == null || value.trim().isEmpty) {
                        return 'Name is required';
                      }
                      if (value.trim().length > 100) {
                        return 'Name must be at most 100 characters';
                      }
                      return null;
                    },
                  ),
                  const SizedBox(height: 16),

                  CustomTextField(
                    controller: _emailController,
                    label: 'Email',
                    keyboardType: TextInputType.emailAddress,
                    validator: (value) {
                      if (value == null || value.trim().isEmpty) {
                        // Accounts created by phone may have no address.
                        final state = context.read<AuthBloc>().state;
                        final hadEmail =
                            state is AuthAuthenticated &&
                            (state.user.email ?? '').isNotEmpty;
                        return hadEmail ? 'Email is required' : null;
                      }
                      return Validators.validateEmail(value);
                    },
                  ),
                  const SizedBox(height: 16),

                  CustomTextField(
                    controller: _bioController,
                    label: 'Bio (Optional)',
                    maxLines: 3,
                    maxLength: 500,
                  ),
                  const SizedBox(height: 16),

                  // Birthdate Section
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('Birthday (Optional)'),
                    subtitle: _selectedBirthdate != null
                        ? Text(
                            DateFormat(
                              'MMMM d, yyyy',
                            ).format(_selectedBirthdate!),
                          )
                        : const Text('Not set'),
                    trailing: const Icon(Icons.calendar_today),
                    onTap: _selectBirthdate,
                  ),

                  const SizedBox(height: 32),

                  // Save Button
                  SizedBox(
                    width: double.infinity,
                    child: CustomButton(
                      text: 'Save Changes',
                      onPressed: isBusy ? null : () => _saveProfile(),
                      isLoading: isSavingProfile,
                    ),
                  ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }
}
