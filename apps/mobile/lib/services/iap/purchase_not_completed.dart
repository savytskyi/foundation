import 'package:flutter/services.dart' show PlatformException;

/// A store purchase that has not (yet) unlocked anything.
class PurchaseNotCompleted implements Exception {
  final String message;

  /// The user closed the store's payment sheet; there is nothing to report.
  final bool isCanceled;

  const PurchaseNotCompleted(this.message, {this.isCanceled = false});

  const PurchaseNotCompleted.canceled()
    : this('Purchase canceled.', isCanceled: true);

  /// The store or our server has not confirmed the payment yet. It is picked up
  /// by a later sync, so it must not be shown as a failure.
  const PurchaseNotCompleted.pending()
    : this(
        'Your purchase is still being processed. It will appear here as soon '
        'as it is confirmed. Please do not buy it again.',
      );

  const PurchaseNotCompleted.notOwned()
    : this(
        'This store purchase belongs to another account. Sign in to that '
        'account to use it.',
      );

  const PurchaseNotCompleted.invalid()
    : this('The store refunded or canceled this purchase.');

  @override
  String toString() => message;
}

bool isAlreadyOwnedError(PlatformException error) {
  final text = '${error.code} ${error.message}'.toLowerCase().replaceAll(
    '_',
    '',
  );
  return text.contains('itemalreadyowned') ||
      text.contains('storekitduplicateproductobject');
}
