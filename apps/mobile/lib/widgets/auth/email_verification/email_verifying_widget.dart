import 'package:flutter/material.dart';

class EmailVerifyingWidget extends StatelessWidget {
  const EmailVerifyingWidget({super.key});

  @override
  Widget build(BuildContext context) {
    return const Scaffold(
      body: Center(
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            CircularProgressIndicator(),
            SizedBox(height: 24),
            Text('Verifying your email...'),
          ],
        ),
      ),
    );
  }
}
