import 'package:flutter/material.dart';
import 'package:flutter_app/widgets/common/custom_loading_indicator.dart';

class AuthLoadingWidget extends StatelessWidget {
  const AuthLoadingWidget({super.key});

  @override
  Widget build(BuildContext context) {
    return const Center(child: CustomLoadingIndicator());
  }
}
