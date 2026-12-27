import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/widgets/profile/state_widgets/edit_profile_form_widget.dart';
import 'package:flutter_app/widgets/profile/state_widgets/edit_profile_loading_widget.dart';
import 'package:flutter_app/widgets/profile/state_widgets/edit_profile_updating_widget.dart';
import 'package:flutter_app/widgets/profile/state_widgets/profile_no_user_widget.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('EditProfileFormWidget validates empty fields', (tester) async {
    final formKey = GlobalKey<FormState>();
    final nameController = TextEditingController();
    final emailController = TextEditingController();
    addTearDown(() {
      nameController.dispose();
      emailController.dispose();
    });

    final user = User(
      id: 'user-1',
      name: 'User One',
      email: 'user@example.com',
    );

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: EditProfileFormWidget(
            user: user,
            formKey: formKey,
            nameController: nameController,
            emailController: emailController,
            onSave: () {},
          ),
        ),
      ),
    );

    expect(formKey.currentState?.validate(), isFalse);
    await tester.pump();

    expect(find.text('Please enter your name'), findsOneWidget);
    expect(find.text('Please enter your email'), findsOneWidget);

    nameController.text = 'User One';
    emailController.text = 'not-an-email';

    expect(formKey.currentState?.validate(), isFalse);
    await tester.pump();

    expect(find.text('Please enter a valid email'), findsOneWidget);
  });

  testWidgets('EditProfileFormWidget shows loading state', (tester) async {
    final formKey = GlobalKey<FormState>();
    final nameController = TextEditingController(text: 'User One');
    final emailController = TextEditingController(text: 'user@example.com');
    addTearDown(() {
      nameController.dispose();
      emailController.dispose();
    });

    final user = User(
      id: 'user-1',
      name: 'User One',
      email: 'user@example.com',
    );

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: EditProfileFormWidget(
            user: user,
            formKey: formKey,
            nameController: nameController,
            emailController: emailController,
            isLoading: true,
          ),
        ),
      ),
    );

    final button = tester.widget<ElevatedButton>(find.byType(ElevatedButton));
    expect(button.onPressed, isNull);
    expect(find.byType(CircularProgressIndicator), findsOneWidget);

    final nameField = tester.widget<TextFormField>(
      find.byType(TextFormField).at(0),
    );
    final emailField = tester.widget<TextFormField>(
      find.byType(TextFormField).at(1),
    );
    expect(nameField.enabled, isFalse);
    expect(emailField.enabled, isFalse);
  });

  testWidgets('EditProfileLoadingWidget shows loading copy', (tester) async {
    await tester.pumpWidget(
      const MaterialApp(home: EditProfileLoadingWidget()),
    );

    expect(find.text('Edit Profile'), findsOneWidget);
    expect(find.text('Loading profile...'), findsOneWidget);
    expect(find.byType(CircularProgressIndicator), findsOneWidget);
  });

  testWidgets('EditProfileUpdatingWidget shows overlay and message', (
    tester,
  ) async {
    final user = User(
      id: 'user-1',
      name: 'User One',
      email: 'user@example.com',
    );

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(body: EditProfileUpdatingWidget(user: user)),
      ),
    );

    expect(find.text('Updating profile...'), findsOneWidget);
    expect(find.byType(CircularProgressIndicator), findsWidgets);
  });

  testWidgets('ProfileNoUserWidget shows placeholder', (tester) async {
    await tester.pumpWidget(const MaterialApp(home: ProfileNoUserWidget()));

    expect(find.text('No user found'), findsOneWidget);
  });
}
