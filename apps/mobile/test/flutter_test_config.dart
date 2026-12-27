import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/blocs/bloc_providers.dart';
import 'package:flutter_app/services/consent_service.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

Future<void> testExecutable(FutureOr<void> Function() testMain) async {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() {
    SharedPreferences.setMockInitialValues({});
    ConsentService().resetForTests();
    FlutterSecureStorage.setMockInitialValues({});
  });
  tearDownAll(() {
    BlocProviders.resetForTests();
  });
  await testMain();
}
