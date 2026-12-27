import 'package:flutter/material.dart';

class ProfileNoUserWidget extends StatelessWidget {
  const ProfileNoUserWidget({super.key});

  @override
  Widget build(BuildContext context) {
    return const Scaffold(body: Center(child: Text('No user found')));
  }
}
