import 'package:flutter/material.dart';

class FAQLoadingWidget extends StatelessWidget {
  const FAQLoadingWidget({super.key});

  @override
  Widget build(BuildContext context) {
    return const Center(child: CircularProgressIndicator());
  }
}
