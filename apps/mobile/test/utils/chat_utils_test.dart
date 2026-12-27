import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/utils/chat_utils.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('normalizePubNubOrigin', () {
    test('returns null for empty or whitespace values', () {
      expect(normalizePubNubOrigin(null), null);
      expect(normalizePubNubOrigin(''), null);
      expect(normalizePubNubOrigin('   '), null);
    });

    test('extracts host from full URL', () {
      expect(normalizePubNubOrigin('https://ps.pndsn.com'), 'ps.pndsn.com');
      expect(
        normalizePubNubOrigin('https://custom.example.com/path'),
        'custom.example.com',
      );
    });

    test('returns host when input is already a host', () {
      expect(normalizePubNubOrigin('ps.pndsn.com'), 'ps.pndsn.com');
    });
  });
}
