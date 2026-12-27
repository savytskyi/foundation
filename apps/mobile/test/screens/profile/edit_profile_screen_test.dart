import 'dart:async';
import 'dart:typed_data';

import 'package:bloc_test/bloc_test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/blocs/profile/profile_bloc.dart';
import 'package:flutter_app/blocs/profile/profile_event.dart';
import 'package:flutter_app/blocs/profile/profile_state.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/screens/profile/edit_profile_screen.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
// ignore: depend_on_referenced_packages
import 'package:image_picker_platform_interface/image_picker_platform_interface.dart';
import 'package:mocktail/mocktail.dart';

class MockAuthBloc extends MockBloc<AuthEvent, AuthState> implements AuthBloc {}

class MockProfileBloc extends MockBloc<ProfileEvent, ProfileState>
    implements ProfileBloc {}

class FakeAuthEvent extends Fake implements AuthEvent {}

class FakeProfileEvent extends Fake implements ProfileEvent {}

void main() {
  final user = User(
    id: 'user-1',
    name: 'Test User',
    email: 'test@example.com',
    bio: 'Existing bio',
    birthdate: DateTime(1990, 4, 12),
  );

  setUpAll(() {
    registerFallbackValue(FakeAuthEvent());
    registerFallbackValue(FakeProfileEvent());
  });

  void stubAuthBloc(
    MockAuthBloc authBloc,
    AuthState state, {
    Stream<AuthState> stream = const Stream<AuthState>.empty(),
  }) {
    when(() => authBloc.state).thenReturn(state);
    whenListen(authBloc, stream, initialState: state);
  }

  void stubProfileBloc(
    MockProfileBloc profileBloc, {
    required ProfileState initialState,
    Stream<ProfileState> stream = const Stream<ProfileState>.empty(),
  }) {
    when(() => profileBloc.state).thenReturn(initialState);
    whenListen(profileBloc, stream, initialState: initialState);
  }

  Widget buildSubject({
    required AuthBloc authBloc,
    required ProfileBloc profileBloc,
  }) {
    return MultiBlocProvider(
      providers: [
        BlocProvider<AuthBloc>.value(value: authBloc),
        BlocProvider<ProfileBloc>.value(value: profileBloc),
      ],
      child: const MaterialApp(home: EditProfileScreen()),
    );
  }

  GoRouter buildRouter() {
    return GoRouter(
      initialLocation: '/profile',
      routes: [
        GoRoute(
          path: '/profile',
          builder: (context, state) =>
              const Scaffold(body: Text('Profile route')),
        ),
        GoRoute(
          path: '/profile/edit',
          builder: (context, state) => const EditProfileScreen(),
        ),
      ],
    );
  }

  Widget buildRoutedSubject({
    required AuthBloc authBloc,
    required ProfileBloc profileBloc,
    required GoRouter router,
  }) {
    return MultiBlocProvider(
      providers: [
        BlocProvider<AuthBloc>.value(value: authBloc),
        BlocProvider<ProfileBloc>.value(value: profileBloc),
      ],
      child: MaterialApp.router(routerConfig: router),
    );
  }

  Future<void> pressSaveButton(WidgetTester tester) async {
    tester
        .widget<TextButton>(find.widgetWithText(TextButton, 'Save'))
        .onPressed
        ?.call();
    await tester.pump();
  }

  testWidgets('prefills authenticated user data and saves profile changes', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final profileBloc = MockProfileBloc();
    stubAuthBloc(authBloc, AuthAuthenticated(user: user));
    stubProfileBloc(profileBloc, initialState: const ProfileInitial());

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, profileBloc: profileBloc),
    );

    expect(find.text('Edit Profile'), findsOneWidget);
    expect(find.text('Basic Information'), findsOneWidget);
    expect(find.text('April 12, 1990'), findsOneWidget);
    expect(find.text('T'), findsOneWidget);

    await tester.enterText(
      find.widgetWithText(TextFormField, 'Full Name'),
      'Updated User',
    );
    await tester.enterText(
      find.widgetWithText(TextFormField, 'Email'),
      'updated@example.com',
    );
    await tester.enterText(
      find.widgetWithText(TextFormField, 'Bio (Optional)'),
      'Updated bio',
    );
    await pressSaveButton(tester);

    verify(
      () => profileBloc.add(
        UpdateUserProfileEvent(
          userId: 'user-1',
          name: 'Updated User',
          email: 'updated@example.com',
          bio: 'Updated bio',
          birthdate: DateTime(1990, 4, 12),
        ),
      ),
    ).called(1);
  });

  testWidgets('validates required name and email before saving', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final profileBloc = MockProfileBloc();
    stubAuthBloc(authBloc, AuthAuthenticated(user: user));
    stubProfileBloc(profileBloc, initialState: const ProfileInitial());

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, profileBloc: profileBloc),
    );

    await tester.enterText(find.widgetWithText(TextFormField, 'Full Name'), '');
    await tester.enterText(find.widgetWithText(TextFormField, 'Email'), '');
    await pressSaveButton(tester);

    expect(find.text('Name is required'), findsOneWidget);
    expect(find.text('Email is required'), findsOneWidget);
    verifyNever(() => profileBloc.add(any()));

    await tester.enterText(
      find.widgetWithText(TextFormField, 'Full Name'),
      'Updated User',
    );
    await tester.enterText(
      find.widgetWithText(TextFormField, 'Email'),
      'not-email',
    );
    await pressSaveButton(tester);

    expect(find.text('Please enter a valid email'), findsOneWidget);
    verifyNever(() => profileBloc.add(any()));
  });

  testWidgets('uses profile state user and disables busy actions', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final profileBloc = MockProfileBloc();
    final loadedUser = User(
      id: 'user-1',
      name: 'Loaded User',
      email: 'loaded@example.com',
    );

    stubAuthBloc(authBloc, AuthAuthenticated(user: user));
    stubProfileBloc(
      profileBloc,
      initialState: ProfileImageUploading(user: loadedUser),
    );

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, profileBloc: profileBloc),
    );

    expect(find.text('Uploading photo...'), findsOneWidget);
    expect(
      tester
          .widget<IconButton>(find.widgetWithIcon(IconButton, Icons.camera_alt))
          .onPressed,
      isNull,
    );
    expect(find.byType(CircularProgressIndicator), findsWidgets);

    final updatingBloc = MockProfileBloc();
    stubProfileBloc(
      updatingBloc,
      initialState: ProfileUpdating(user: loadedUser),
    );
    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, profileBloc: updatingBloc),
    );

    expect(
      tester.widget<TextButton>(find.byType(TextButton).first).onPressed,
      isNull,
    );
    expect(find.byType(CircularProgressIndicator), findsWidgets);
  });

  testWidgets('shows sign-in and profile error feedback', (tester) async {
    final authBloc = MockAuthBloc();
    final profileBloc = MockProfileBloc();
    final controller = StreamController<ProfileState>();
    addTearDown(controller.close);

    stubAuthBloc(authBloc, const AuthUnauthenticated());
    stubProfileBloc(
      profileBloc,
      initialState: const ProfileInitial(),
      stream: controller.stream,
    );

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, profileBloc: profileBloc),
    );

    await tester.tap(find.text('Change photo'));
    await tester.pump();
    expect(find.text('Please sign in to update your photo'), findsOneWidget);

    ScaffoldMessenger.of(
      tester.element(find.byType(EditProfileScreen)),
    ).hideCurrentSnackBar();
    await tester.pump();

    controller.add(const ProfileError(message: 'Update failed'));
    await tester.pump();
    expect(
      find.text('Failed to update profile: Update failed'),
      findsOneWidget,
    );
  });

  testWidgets('selects a birthdate from the date picker', (tester) async {
    final authBloc = MockAuthBloc();
    final profileBloc = MockProfileBloc();
    final userWithoutBirthdate = User(
      id: 'user-1',
      name: 'Test User',
      email: 'test@example.com',
    );

    stubAuthBloc(authBloc, AuthAuthenticated(user: userWithoutBirthdate));
    stubProfileBloc(profileBloc, initialState: const ProfileInitial());

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, profileBloc: profileBloc),
    );

    expect(find.text('Not set'), findsOneWidget);

    final birthdayTile = find.ancestor(
      of: find.text('Birthday (Optional)'),
      matching: find.byType(ListTile),
    );
    await tester.ensureVisible(birthdayTile);
    await tester.pumpAndSettle();
    await tester.tap(birthdayTile);
    await tester.pumpAndSettle();
    await tester.tap(find.text('OK'));
    await tester.pumpAndSettle();

    expect(find.text('Not set'), findsNothing);
  });

  testWidgets('uses the loaded profile user for avatar content', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final profileBloc = MockProfileBloc();
    final loadedUser = User(
      id: 'user-1',
      name: 'Loaded User',
      email: 'loaded@example.com',
    );

    stubAuthBloc(authBloc, AuthAuthenticated(user: user));
    stubProfileBloc(profileBloc, initialState: ProfileLoaded(user: loadedUser));

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, profileBloc: profileBloc),
    );

    expect(find.text('L'), findsOneWidget);
  });

  testWidgets('shows profile photo without initials when available', (
    tester,
  ) async {
    final originalOnError = FlutterError.onError;
    FlutterError.onError = (details) {
      if (details.exception is NetworkImageLoadException) {
        return;
      }
      originalOnError?.call(details);
    };
    addTearDown(() => FlutterError.onError = originalOnError);

    final authBloc = MockAuthBloc();
    final profileBloc = MockProfileBloc();
    final photoUser = User(
      id: 'user-1',
      name: 'Photo User',
      email: 'photo@example.com',
      profilePhotoUrl: 'https://example.com/profile.png',
    );

    stubAuthBloc(authBloc, AuthAuthenticated(user: photoUser));
    stubProfileBloc(profileBloc, initialState: const ProfileInitial());

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, profileBloc: profileBloc),
    );

    final avatar = tester
        .widgetList<CircleAvatar>(find.byType(CircleAvatar))
        .singleWhere((avatar) => avatar.radius == 60);
    final image = avatar.backgroundImage as NetworkImage?;

    expect(image?.url, 'https://example.com/profile.png');
    expect(avatar.child, isNull);
    expect(find.text('P'), findsNothing);
  });

  testWidgets('shows anonymous avatar fallback when no user is available', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final profileBloc = MockProfileBloc();

    stubAuthBloc(authBloc, const AuthUnauthenticated());
    stubProfileBloc(profileBloc, initialState: const ProfileInitial());

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, profileBloc: profileBloc),
    );

    expect(find.text('?'), findsOneWidget);
  });

  testWidgets('shows image picker failures for authenticated users', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final profileBloc = MockProfileBloc();
    final originalImagePickerPlatform = ImagePickerPlatform.instance;
    ImagePickerPlatform.instance = _ThrowingImagePickerPlatform();
    addTearDown(() {
      ImagePickerPlatform.instance = originalImagePickerPlatform;
    });

    stubAuthBloc(authBloc, AuthAuthenticated(user: user));
    stubProfileBloc(profileBloc, initialState: const ProfileInitial());

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, profileBloc: profileBloc),
    );

    await tester.tap(find.text('Change photo'));
    await tester.pumpAndSettle();

    expect(
      find.textContaining('Failed to select profile photo:'),
      findsOneWidget,
    );
  });

  testWidgets('does not upload when image picking is cancelled', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final profileBloc = MockProfileBloc();
    final originalImagePickerPlatform = ImagePickerPlatform.instance;
    ImagePickerPlatform.instance = _PickingImagePickerPlatform(null);
    addTearDown(() {
      ImagePickerPlatform.instance = originalImagePickerPlatform;
    });

    stubAuthBloc(authBloc, AuthAuthenticated(user: user));
    stubProfileBloc(profileBloc, initialState: const ProfileInitial());

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, profileBloc: profileBloc),
    );

    await tester.tap(find.text('Change photo'));
    await tester.pumpAndSettle();

    verifyNever(() => profileBloc.add(any()));
    expect(find.text('Uploading photo...'), findsNothing);
  });

  testWidgets('uploads the selected profile image', (tester) async {
    final authBloc = MockAuthBloc();
    final profileBloc = MockProfileBloc();
    final picker = _PickingImagePickerPlatform(
      XFile.fromData(
        Uint8List.fromList([1, 2, 3, 4]),
        name: 'avatar.png',
        mimeType: 'image/png',
      ),
    );
    final originalImagePickerPlatform = ImagePickerPlatform.instance;
    ImagePickerPlatform.instance = picker;
    addTearDown(() {
      ImagePickerPlatform.instance = originalImagePickerPlatform;
    });

    stubAuthBloc(authBloc, AuthAuthenticated(user: user));
    stubProfileBloc(profileBloc, initialState: const ProfileInitial());

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, profileBloc: profileBloc),
    );

    await tester.tap(find.text('Change photo'));
    await tester.pump();

    expect(picker.lastSource, ImageSource.gallery);
    verify(
      () => profileBloc.add(
        const UploadProfileImageEvent(
          userId: 'user-1',
          imageBase64: 'AQIDBA==',
        ),
      ),
    ).called(1);
    expect(find.text('Uploading photo...'), findsOneWidget);
  });

  testWidgets('refreshes auth and pops after a successful profile save', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final profileBloc = MockProfileBloc();
    final controller = StreamController<ProfileState>();
    final router = buildRouter();
    addTearDown(controller.close);
    addTearDown(router.dispose);

    stubAuthBloc(authBloc, AuthAuthenticated(user: user));
    stubProfileBloc(
      profileBloc,
      initialState: const ProfileInitial(),
      stream: controller.stream,
    );

    await tester.pumpWidget(
      buildRoutedSubject(
        authBloc: authBloc,
        profileBloc: profileBloc,
        router: router,
      ),
    );
    unawaited(router.push('/profile/edit'));
    await tester.pumpAndSettle();

    await tester.enterText(
      find.widgetWithText(TextFormField, 'Full Name'),
      'Updated User',
    );
    await pressSaveButton(tester);

    controller.add(
      ProfileLoaded(
        user: User(
          id: 'user-1',
          name: 'Updated User',
          email: 'updated@example.com',
        ),
      ),
    );
    await tester.pump();
    await tester.pumpAndSettle();

    verify(() => authBloc.add(const RefreshCurrentUserEvent())).called(1);
    expect(find.text('Profile route'), findsOneWidget);
    expect(find.text('Profile updated successfully'), findsOneWidget);
  });
}

class _ThrowingImagePickerPlatform extends ImagePickerPlatform {
  @override
  Future<XFile?> getImageFromSource({
    required ImageSource source,
    ImagePickerOptions options = const ImagePickerOptions(),
  }) async {
    throw Exception('gallery unavailable');
  }
}

class _PickingImagePickerPlatform extends ImagePickerPlatform {
  _PickingImagePickerPlatform(this.image);

  final XFile? image;
  ImageSource? lastSource;

  @override
  Future<XFile?> getImageFromSource({
    required ImageSource source,
    ImagePickerOptions options = const ImagePickerOptions(),
  }) async {
    lastSource = source;
    return image;
  }
}
