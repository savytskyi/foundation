import 'package:flutter/material.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/widgets/profile/state_widgets/edit_profile_form_widget.dart';

class EditProfileUpdatingWidget extends StatelessWidget {
  final User user;

  const EditProfileUpdatingWidget({super.key, required this.user});

  @override
  Widget build(BuildContext context) {
    return Stack(
      children: [
        // Show the form in the background
        EditProfileFormWidget(
          user: user,
          formKey: GlobalKey<FormState>(),
          nameController: TextEditingController(text: user.name),
          emailController: TextEditingController(text: user.email ?? ''),
          isLoading: true, // Disable form while updating
        ),
        // Overlay loading indicator
        Positioned.fill(
          child: Container(
            color: Colors.black.withValues(alpha: 0.3),
            child: const Center(
              child: Card(
                child: Padding(
                  padding: EdgeInsets.all(24),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      CircularProgressIndicator(),
                      SizedBox(height: 16),
                      Text(
                        'Updating profile...',
                        style: TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w500,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ],
    );
  }
}
