import 'package:flutter_test/flutter_test.dart' show TestWidgetsFlutterBinding;

void main() {
  // This is a test-specific main function.
  // It does not initialize Firebase or run the actual app.
  // It only ensures the Flutter binding is initialized for widget tests.
  TestWidgetsFlutterBinding.ensureInitialized();
}
