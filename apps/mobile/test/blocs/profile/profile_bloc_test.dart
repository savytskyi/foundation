import 'package:flutter_test/flutter_test.dart';
import 'package:mockito/annotations.dart';
import 'package:mockito/mockito.dart';
import 'package:flutter_app/blocs/profile/profile_bloc.dart';
import 'package:flutter_app/blocs/profile/profile_event.dart';
import 'package:flutter_app/blocs/profile/profile_state.dart';
import 'package:flutter_app/repositories/auth_repository.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:bloc_test/bloc_test.dart';

import 'profile_bloc_test.mocks.dart';

@GenerateMocks([AuthRepository])
void main() {
  late MockAuthRepository mockAuthRepository;
  final user = User(id: '1', name: 'Test User', email: 'test@test.com');

  setUp(() {
    mockAuthRepository = MockAuthRepository();
  });

  test('initial state is ProfileInitial', () {
    final profileBloc = ProfileBloc(authRepository: mockAuthRepository);
    expect(profileBloc.state, const ProfileInitial());
    profileBloc.close();
  });

  group('LoadUserProfileEvent', () {
    blocTest<ProfileBloc, ProfileState>(
      'emits [ProfileLoading, ProfileLoaded] when user is found',
      setUp: () {
        when(mockAuthRepository.getCurrentUser()).thenAnswer((_) async => user);
      },
      build: () => ProfileBloc(authRepository: mockAuthRepository),
      act: (bloc) => bloc.add(const LoadUserProfileEvent(userId: '1')),
      expect: () => [const ProfileLoading(), ProfileLoaded(user: user)],
    );

    blocTest<ProfileBloc, ProfileState>(
      'emits [ProfileLoading, ProfileError] when user is not found',
      setUp: () {
        when(mockAuthRepository.getCurrentUser()).thenAnswer((_) async => null);
      },
      build: () => ProfileBloc(authRepository: mockAuthRepository),
      act: (bloc) => bloc.add(const LoadUserProfileEvent(userId: '1')),
      expect: () => [
        const ProfileLoading(),
        const ProfileError(message: 'User not found'),
      ],
    );

    blocTest<ProfileBloc, ProfileState>(
      'emits [ProfileLoading, ProfileError] when getCurrentUser throws an exception',
      setUp: () {
        when(
          mockAuthRepository.getCurrentUser(),
        ).thenThrow(Exception('Error fetching user'));
      },
      build: () => ProfileBloc(authRepository: mockAuthRepository),
      act: (bloc) => bloc.add(const LoadUserProfileEvent(userId: '1')),
      expect: () => [
        const ProfileLoading(),
        isA<ProfileError>().having(
          (e) => e.message,
          'message',
          'Error fetching user',
        ),
      ],
    );
  });

  group('UpdateUserProfileEvent', () {
    final birthdate = DateTime(1990, 5, 20);
    final updatedUser = User(
      id: '1',
      name: 'Updated User',
      email: 'updated@test.com',
      bio: 'Updated bio',
      birthdate: birthdate,
    );

    blocTest<ProfileBloc, ProfileState>(
      'emits [ProfileUpdating, ProfileLoaded] from loaded state',
      setUp: () {
        when(
          mockAuthRepository.updateProfile(
            userId: '1',
            name: 'Updated User',
            email: 'updated@test.com',
            bio: 'Updated bio',
            birthdate: birthdate,
          ),
        ).thenAnswer((_) async => updatedUser);
      },
      build: () => ProfileBloc(authRepository: mockAuthRepository),
      seed: () => ProfileLoaded(user: user),
      act: (bloc) => bloc.add(
        UpdateUserProfileEvent(
          userId: '1',
          name: 'Updated User',
          email: 'updated@test.com',
          bio: 'Updated bio',
          birthdate: birthdate,
        ),
      ),
      expect: () => [
        ProfileUpdating(user: user),
        ProfileLoaded(user: updatedUser),
      ],
      verify: (_) {
        verify(
          mockAuthRepository.updateProfile(
            userId: '1',
            name: 'Updated User',
            email: 'updated@test.com',
            bio: 'Updated bio',
            birthdate: birthdate,
          ),
        ).called(1);
      },
    );

    blocTest<ProfileBloc, ProfileState>(
      'emits [ProfileLoading, ProfileLoaded] when no profile is loaded',
      setUp: () {
        when(
          mockAuthRepository.updateProfile(
            userId: '1',
            name: 'Updated User',
            email: null,
            bio: null,
            birthdate: null,
          ),
        ).thenAnswer((_) async => updatedUser);
      },
      build: () => ProfileBloc(authRepository: mockAuthRepository),
      act: (bloc) => bloc.add(
        const UpdateUserProfileEvent(userId: '1', name: 'Updated User'),
      ),
      expect: () => [const ProfileLoading(), ProfileLoaded(user: updatedUser)],
    );

    blocTest<ProfileBloc, ProfileState>(
      'emits ProfileError when update fails',
      setUp: () {
        when(
          mockAuthRepository.updateProfile(
            userId: '1',
            name: 'Updated User',
            email: null,
            bio: null,
            birthdate: null,
          ),
        ).thenThrow(Exception('Update failed'));
      },
      build: () => ProfileBloc(authRepository: mockAuthRepository),
      seed: () => ProfileLoaded(user: user),
      act: (bloc) => bloc.add(
        const UpdateUserProfileEvent(userId: '1', name: 'Updated User'),
      ),
      expect: () => [
        ProfileUpdating(user: user),
        isA<ProfileError>().having(
          (state) => state.message,
          'message',
          'Update failed',
        ),
        ProfileLoaded(user: user),
      ],
    );
  });

  group('UploadProfileImageEvent', () {
    const imageBase64 = 'base64-photo';
    final updatedUser = User(
      id: '1',
      name: 'Test User',
      email: 'test@test.com',
      profilePhotoUrl: 'https://example.com/photo.jpg',
    );

    blocTest<ProfileBloc, ProfileState>(
      'emits [ProfileImageUploading, ProfileLoaded] from loaded state',
      setUp: () {
        when(
          mockAuthRepository.uploadProfileImage(
            userId: '1',
            imageBase64: imageBase64,
          ),
        ).thenAnswer((_) async => updatedUser);
      },
      build: () => ProfileBloc(authRepository: mockAuthRepository),
      seed: () => ProfileLoaded(user: user),
      act: (bloc) => bloc.add(
        const UploadProfileImageEvent(userId: '1', imageBase64: imageBase64),
      ),
      expect: () => [
        ProfileImageUploading(user: user),
        ProfileLoaded(user: updatedUser),
      ],
      verify: (_) {
        verify(
          mockAuthRepository.uploadProfileImage(
            userId: '1',
            imageBase64: imageBase64,
          ),
        ).called(1);
      },
    );

    blocTest<ProfileBloc, ProfileState>(
      'emits [ProfileLoading, ProfileLoaded] when no loaded user is present',
      setUp: () {
        when(
          mockAuthRepository.uploadProfileImage(
            userId: '1',
            imageBase64: imageBase64,
          ),
        ).thenAnswer((_) async => updatedUser);
      },
      build: () => ProfileBloc(authRepository: mockAuthRepository),
      act: (bloc) => bloc.add(
        const UploadProfileImageEvent(userId: '1', imageBase64: imageBase64),
      ),
      expect: () => [const ProfileLoading(), ProfileLoaded(user: updatedUser)],
    );

    blocTest<ProfileBloc, ProfileState>(
      'emits ProfileError when upload fails',
      setUp: () {
        when(
          mockAuthRepository.uploadProfileImage(
            userId: '1',
            imageBase64: imageBase64,
          ),
        ).thenThrow(Exception('Upload failed'));
      },
      build: () => ProfileBloc(authRepository: mockAuthRepository),
      seed: () => ProfileLoaded(user: user),
      act: (bloc) => bloc.add(
        const UploadProfileImageEvent(userId: '1', imageBase64: imageBase64),
      ),
      expect: () => [
        ProfileImageUploading(user: user),
        isA<ProfileError>().having(
          (state) => state.message,
          'message',
          'Upload failed',
        ),
        ProfileLoaded(user: user),
      ],
    );
  });

  group('DeleteAccountEvent', () {
    blocTest<ProfileBloc, ProfileState>(
      'emits [ProfileDeleting, ProfileDeleted] when deletion succeeds',
      setUp: () {
        when(
          mockAuthRepository.deleteAccount('1', password: 'password123'),
        ).thenAnswer((_) async => ['APPLE']);
      },
      build: () => ProfileBloc(authRepository: mockAuthRepository),
      act: (bloc) => bloc.add(
        const DeleteAccountEvent(userId: '1', password: 'password123'),
      ),
      expect: () => [
        const ProfileDeleting(),
        const ProfileDeleted(activeStoreSubscriptions: ['APPLE']),
      ],
      verify: (_) {
        verify(
          mockAuthRepository.deleteAccount('1', password: 'password123'),
        ).called(1);
      },
    );

    blocTest<ProfileBloc, ProfileState>(
      'emits [ProfileDeleting, ProfileError] when deletion fails',
      setUp: () {
        when(
          mockAuthRepository.deleteAccount('1', password: null),
        ).thenThrow(Exception('Deletion failed'));
      },
      build: () => ProfileBloc(authRepository: mockAuthRepository),
      act: (bloc) => bloc.add(const DeleteAccountEvent(userId: '1')),
      expect: () => [
        const ProfileDeleting(),
        isA<ProfileError>().having(
          (state) => state.message,
          'message',
          'Deletion failed',
        ),
      ],
    );
  });
}
