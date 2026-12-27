import 'dart:async';

import 'package:flutter/services.dart' show PlatformException;
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/services/iap/iap_purchase_tracker.dart';
import 'package:flutter_app/services/iap/purchase_not_completed.dart';
import 'package:in_app_purchase/in_app_purchase.dart';
import 'package:in_app_purchase_android/billing_client_wrappers.dart';
import 'package:in_app_purchase_android/in_app_purchase_android.dart';
import 'package:in_app_purchase_platform_interface/in_app_purchase_platform_interface.dart';
import 'package:in_app_purchase_storekit/in_app_purchase_storekit.dart';

PurchaseDetails _buildPurchase({
  required String productId,
  required String verificationData,
  String? purchaseId,
  PurchaseStatus status = PurchaseStatus.purchased,
  bool pendingCompletePurchase = false,
  IAPError? error,
}) {
  final details = PurchaseDetails(
    purchaseID: purchaseId,
    productID: productId,
    verificationData: PurchaseVerificationData(
      localVerificationData: 'local',
      serverVerificationData: verificationData,
      source: 'test',
    ),
    transactionDate: DateTime.now().millisecondsSinceEpoch.toString(),
    status: status,
  );
  details.pendingCompletePurchase = pendingCompletePurchase;
  details.error = error;
  return details;
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late IAPPurchaseTracker tracker;

  setUp(() {
    tracker = IAPPurchaseTracker();
    tracker.reset();
    tracker.setConsumableProductIds(['credits']);
    tracker.setSubscriptionProductIds(['sub.annual', 'sub.monthly']);
  });

  tearDown(() {
    tracker.reset();
    tracker.dispose();
  });

  for (final apple in [true, false]) {
    test(
      '${apple ? 'Apple' : 'Play'} ignores another checkout of the same SKU',
      () async {
        PurchaseDetails receipt(String identity, String reference) {
          if (apple) {
            return SK2PurchaseDetails(
              productID: 'credits',
              purchaseID: reference,
              verificationData: PurchaseVerificationData(
                localVerificationData: '',
                serverVerificationData: reference,
                source: 'app_store',
              ),
              transactionDate: null,
              status: PurchaseStatus.purchased,
              appAccountToken: identity,
            );
          }
          return GooglePlayPurchaseDetails.fromPurchase(
            PurchaseWrapper(
              orderId: reference,
              packageName: 'com.fixture.app',
              purchaseTime: 0,
              purchaseToken: reference,
              signature: '',
              products: const ['credits'],
              isAutoRenewing: false,
              originalJson: '',
              isAcknowledged: false,
              purchaseState: PurchaseStateWrapper.purchased,
              obfuscatedProfileId: identity,
            ),
          ).single;
        }

        tracker.prepareCheckout(attemptId: 'current-attempt');
        final older = receipt('earlier-attempt', 'earlier-receipt');
        tracker.handlePurchaseUpdates([older]);
        final waiting = tracker.waitForNextPurchaseUpdate(productId: 'credits');
        final exact = receipt('current-attempt', 'exact-receipt');
        tracker.handlePurchaseUpdates([exact]);

        expect(await waiting, same(exact));
        expect(tracker.activePurchases, contains(older));
      },
    );
  }

  test('dedupes purchases by verification token when purchaseID is null', () {
    final purchaseA = _buildPurchase(
      productId: 'credits',
      verificationData: 'token_123',
    );
    final purchaseB = _buildPurchase(
      productId: 'credits',
      verificationData: 'token_123',
    );

    tracker.handlePurchaseUpdates([purchaseA, purchaseB]);

    expect(tracker.activePurchases.length, 1);
  });

  test('dedupes purchases by purchaseID when present', () {
    final purchaseA = _buildPurchase(
      productId: 'credits',
      verificationData: 'token_123',
      purchaseId: 'purchase_1',
    );
    final purchaseB = _buildPurchase(
      productId: 'credits',
      verificationData: 'token_456',
      purchaseId: 'purchase_1',
    );

    tracker.handlePurchaseUpdates([purchaseA, purchaseB]);

    expect(tracker.activePurchases.length, 1);
    expect(tracker.activePurchases.first.purchaseID, 'purchase_1');
  });

  test('schedules sync callback for new purchases', () async {
    var callbackCount = 0;
    tracker.setOnSubscriptionsUpdatedCallback(() {
      callbackCount += 1;
    });

    final purchase = _buildPurchase(
      productId: 'sub.monthly',
      verificationData: 'token_123',
      purchaseId: 'purchase_1',
    );

    tracker.handlePurchaseUpdates([purchase]);

    expect(tracker.hasActiveSubscriptionsSynced, isTrue);

    await Future<void>.delayed(const Duration(milliseconds: 600));
    expect(callbackCount, 1);
  });

  testWidgets('sync callback clears processed consumables after debounce', (
    tester,
  ) async {
    var callbackCount = 0;
    tracker.setOnSubscriptionsUpdatedCallback(() {
      callbackCount += 1;
    });

    final credits = _buildPurchase(
      productId: 'credits',
      verificationData: 'token_clear_after_sync',
      purchaseId: 'purchase_clear_after_sync',
    );

    tracker.handlePurchaseUpdates([credits]);

    expect(tracker.activePurchases, [credits]);

    await tester.pump(const Duration(milliseconds: 500));
    expect(callbackCount, 1);

    await tester.pump(const Duration(seconds: 2));
    expect(tracker.activePurchases, isEmpty);
  });

  test('reset preserves subscriptions callback wiring', () async {
    var callbackCount = 0;
    tracker.setOnSubscriptionsUpdatedCallback(() {
      callbackCount += 1;
    });

    tracker.reset();

    final purchase = _buildPurchase(
      productId: 'sub.monthly',
      verificationData: 'token_after_reset',
      purchaseId: 'purchase_after_reset',
    );

    tracker.handlePurchaseUpdates([purchase]);

    await Future<void>.delayed(const Duration(milliseconds: 600));
    expect(callbackCount, 1);
  });

  test('filters one-time purchases from subscriptions', () {
    final subscription = _buildPurchase(
      productId: 'sub.annual',
      verificationData: 'token_sub',
      purchaseId: 'purchase_sub',
    );
    final credits = _buildPurchase(
      productId: 'credits',
      verificationData: 'token_credits',
      purchaseId: 'purchase_credits',
    );
    final premium = _buildPurchase(
      productId: 'premium_pack',
      verificationData: 'token_premium',
      purchaseId: 'purchase_premium',
    );

    tracker.handlePurchaseUpdates([subscription, credits, premium]);

    final oneTimePurchases = tracker.getOneTimePurchases();

    expect(oneTimePurchases.length, 2);
    expect(oneTimePurchases.any((p) => p.productID == 'credits'), isTrue);
    expect(oneTimePurchases.any((p) => p.productID == 'premium_pack'), isTrue);
  });

  test('getActiveSubscriptions exposes tracked active purchases', () {
    final subscription = _buildPurchase(
      productId: 'sub.monthly',
      verificationData: 'token_active_subscription',
      purchaseId: 'purchase_active_subscription',
    );

    tracker.handlePurchaseUpdates([subscription]);

    expect(tracker.getActiveSubscriptions(), [subscription]);
  });

  test(
    'returns all purchases as one-time when subscription IDs are not configured',
    () {
      tracker.setSubscriptionProductIds([]);

      final subscription = _buildPurchase(
        productId: 'sub.annual',
        verificationData: 'token_sub',
        purchaseId: 'purchase_sub',
      );

      tracker.handlePurchaseUpdates([subscription]);

      final oneTimePurchases = tracker.getOneTimePurchases();

      expect(oneTimePurchases.length, 1);
      expect(oneTimePurchases.first.productID, 'sub.annual');
    },
  );

  test('clearProcessedConsumables removes consumable purchases', () {
    final credits = _buildPurchase(
      productId: 'credits',
      verificationData: 'token_credits',
      purchaseId: 'purchase_credits',
    );
    final premium = _buildPurchase(
      productId: 'premium_pack',
      verificationData: 'token_premium',
      purchaseId: 'purchase_premium',
    );

    tracker.handlePurchaseUpdates([credits, premium]);
    expect(tracker.activePurchases.length, 2);

    tracker.clearProcessedConsumables();

    expect(tracker.activePurchases.length, 1);
    expect(tracker.activePurchases.first.productID, 'premium_pack');
  });

  test('clearProcessedConsumables keeps pending consumables for retry', () {
    final credits = _buildPurchase(
      productId: 'credits',
      verificationData: 'token_credits',
      purchaseId: 'purchase_credits',
      pendingCompletePurchase: true,
    );

    tracker.handlePurchaseUpdates([credits]);
    tracker.clearProcessedConsumables();

    expect(tracker.activePurchases, [credits]);

    tracker.markPurchaseCompleted(credits);
    tracker.clearProcessedConsumables();

    expect(tracker.activePurchases, isEmpty);
  });

  test(
    'pendingCompletionPurchases includes purchased and restored purchases',
    () {
      final pendingPurchased = _buildPurchase(
        productId: 'credits',
        verificationData: 'token_pending_purchased',
        purchaseId: 'purchase_pending_purchased',
        pendingCompletePurchase: true,
      );
      final pendingRestored = _buildPurchase(
        productId: 'sub.monthly',
        verificationData: 'token_pending_restored',
        purchaseId: 'purchase_pending_restored',
        status: PurchaseStatus.restored,
        pendingCompletePurchase: true,
      );
      final completedPurchased = _buildPurchase(
        productId: 'premium_pack',
        verificationData: 'token_completed',
        purchaseId: 'purchase_completed',
      );
      final stillPending = _buildPurchase(
        productId: 'sub.annual',
        verificationData: 'token_still_pending',
        purchaseId: 'purchase_still_pending',
        status: PurchaseStatus.pending,
        pendingCompletePurchase: true,
      );

      tracker.handlePurchaseUpdates([
        pendingPurchased,
        pendingRestored,
        completedPurchased,
        stillPending,
      ]);

      expect(tracker.pendingCompletionPurchases, [
        pendingPurchased,
        pendingRestored,
      ]);
    },
  );

  test('handles pending, error, and canceled purchases without crashing', () {
    final pending = _buildPurchase(
      productId: 'sub.monthly',
      verificationData: 'token_pending',
      status: PurchaseStatus.pending,
    );
    final error = _buildPurchase(
      productId: 'sub.monthly',
      verificationData: 'token_error',
      status: PurchaseStatus.error,
      error: IAPError(
        source: 'test',
        code: 'purchase_error',
        message: 'BillingResponse.developerError',
      ),
    );
    final canceled = _buildPurchase(
      productId: 'sub.monthly',
      verificationData: 'token_canceled',
      status: PurchaseStatus.canceled,
    );

    tracker.handlePurchaseUpdates([pending, error, canceled]);

    expect(tracker.activePurchases, isEmpty);
  });

  test('developerError fails pending purchase wait immediately', () async {
    final waiter = tracker.waitForNextPurchaseUpdate(
      timeout: const Duration(seconds: 1),
    );
    final error = _buildPurchase(
      productId: 'sub.monthly',
      verificationData: 'token_developer_error',
      status: PurchaseStatus.error,
      error: IAPError(
        source: 'google_play',
        code: 'purchase_error',
        message: 'BillingResponse.developerError',
      ),
    );

    tracker.handlePurchaseUpdates([error]);

    await expectLater(
      waiter,
      throwsA(
        isA<StateError>().having(
          (error) => error.message,
          'message',
          contains('Google Play Billing rejected'),
        ),
      ),
    );
    expect(tracker.activePurchases, isEmpty);
    expect(tracker.hasActiveSubscriptionsSynced, isFalse);
  });

  test('ordinary purchase errors fail pending purchase wait', () async {
    final waiter = tracker.waitForNextPurchaseUpdate(
      timeout: const Duration(milliseconds: 10),
    );
    final error = _buildPurchase(
      productId: 'sub.monthly',
      verificationData: 'token_network_error',
      status: PurchaseStatus.error,
      error: IAPError(
        source: 'google_play',
        code: 'purchase_error',
        message: 'Network unavailable',
      ),
    );

    tracker.handlePurchaseUpdates([error]);

    await expectLater(
      waiter,
      throwsA(
        isA<PlatformException>().having(
          (error) => error.message,
          'message',
          contains('Network unavailable'),
        ),
      ),
    );
  });

  test('a purchase waiting for approval ends the wait as pending', () async {
    final waiter = tracker.waitForNextPurchaseUpdate(productId: 'credits');

    tracker.handlePurchaseUpdates([
      _buildPurchase(
        productId: 'credits',
        verificationData: 'token_pending',
        status: PurchaseStatus.pending,
      ),
    ]);

    await expectLater(
      waiter,
      throwsA(
        isA<PurchaseNotCompleted>().having(
          (error) => error.isCanceled,
          'isCanceled',
          isFalse,
        ),
      ),
    );
    expect(tracker.activePurchases, isEmpty);
  });

  test('a cancellation without product id ends the current wait', () async {
    final waiter = tracker.waitForNextPurchaseUpdate(productId: 'credits');

    // This is how Google Play reports it.
    tracker.handlePurchaseUpdates([
      _buildPurchase(
        productId: '',
        verificationData: '',
        status: PurchaseStatus.canceled,
      ),
    ]);

    await expectLater(waiter, throwsA(isA<PurchaseNotCompleted>()));
  });

  test('signing out ends a running wait', () async {
    final waiter = tracker.waitForNextPurchaseUpdate(productId: 'credits');
    final ended = expectLater(waiter, throwsA(isA<PurchaseNotCompleted>()));

    tracker.reset();

    await ended;
  });

  test('keeps the newest answer of the store', () {
    for (final pending in [true, false]) {
      tracker.addPurchases([
        _buildPurchase(
          productId: 'sub.monthly',
          verificationData: 'token',
          purchaseId: 'purchase',
          pendingCompletePurchase: pending,
        ),
      ]);
    }

    expect(tracker.activePurchases, hasLength(1));
    expect(tracker.activePurchases.single.pendingCompletePurchase, isFalse);
  });

  test('canceled purchase received before wait fails the wait', () async {
    tracker.resetSyncFlag();
    tracker.handlePurchaseUpdates([
      _buildPurchase(
        productId: 'credits',
        verificationData: 'token_canceled_before_wait',
        status: PurchaseStatus.canceled,
      ),
    ]);

    await expectLater(
      tracker.waitForNextPurchaseUpdate(
        productId: 'credits',
        timeout: const Duration(milliseconds: 10),
      ),
      throwsA(
        isA<PurchaseNotCompleted>().having(
          (error) => error.message,
          'message',
          contains('Purchase canceled'),
        ),
      ),
    );
  });

  test('canceled purchase beats completed update in same batch', () async {
    final waiter = tracker.waitForNextPurchaseUpdate(
      productId: 'credits',
      timeout: const Duration(milliseconds: 500),
    );

    tracker.handlePurchaseUpdates([
      _buildPurchase(
        productId: 'credits',
        verificationData: 'token_completed_same_batch',
        purchaseId: 'purchase_completed_same_batch',
      ),
      _buildPurchase(
        productId: 'credits',
        verificationData: 'token_canceled_same_batch',
        status: PurchaseStatus.canceled,
      ),
    ]);

    await expectLater(
      waiter,
      throwsA(
        isA<PurchaseNotCompleted>().having(
          (error) => error.message,
          'message',
          contains('Purchase canceled'),
        ),
      ),
    );
  });

  test('canceled update is not deduped against completed update', () async {
    final waiter = tracker.waitForNextPurchaseUpdate(
      productId: 'credits',
      timeout: const Duration(milliseconds: 500),
    );

    tracker.handlePurchaseUpdates([
      _buildPurchase(productId: 'credits', verificationData: ''),
      _buildPurchase(
        productId: 'credits',
        verificationData: '',
        status: PurchaseStatus.canceled,
      ),
    ]);

    await expectLater(
      waiter,
      throwsA(
        isA<PurchaseNotCompleted>().having(
          (error) => error.message,
          'message',
          contains('Purchase canceled'),
        ),
      ),
    );
  });

  test(
    'waitForNextPurchaseUpdate completes when new purchases are received',
    () async {
      final waiter = tracker.waitForNextPurchaseUpdate(
        timeout: const Duration(milliseconds: 500),
      );

      final purchase = _buildPurchase(
        productId: 'sub.monthly',
        verificationData: 'token_new_purchase',
        purchaseId: 'purchase_new',
        pendingCompletePurchase: true,
      );

      tracker.handlePurchaseUpdates([purchase]);

      final result = await waiter;
      expect(result?.productID, 'sub.monthly');
    },
  );

  test('waitForNextPurchaseUpdate waits for the requested product', () async {
    final waiter = tracker.waitForNextPurchaseUpdate(
      productId: 'credits',
      timeout: const Duration(milliseconds: 500),
    );

    tracker.handlePurchaseUpdates([
      _buildPurchase(
        productId: 'sub.monthly',
        verificationData: 'token_subscription',
        purchaseId: 'purchase_subscription',
      ),
    ]);

    tracker.handlePurchaseUpdates([
      _buildPurchase(
        productId: 'credits',
        verificationData: 'token_credits',
        purchaseId: 'purchase_credits',
      ),
    ]);

    final result = await waiter;
    expect(result?.productID, 'credits');
  });

  test(
    'waitForNextPurchaseUpdate shares a same-product pending wait',
    () async {
      final firstWaiter = tracker.waitForNextPurchaseUpdate(
        productId: 'credits',
        timeout: const Duration(milliseconds: 500),
      );
      final secondWaiter = tracker.waitForNextPurchaseUpdate(
        productId: 'credits',
        timeout: const Duration(milliseconds: 500),
      );

      final purchase = _buildPurchase(
        productId: 'credits',
        verificationData: 'token_shared_wait',
        purchaseId: 'purchase_shared_wait',
      );
      tracker.handlePurchaseUpdates([purchase]);

      expect(await firstWaiter, same(purchase));
      expect(await secondWaiter, same(purchase));
    },
  );

  test(
    'waitForNextPurchaseUpdate rejects a different concurrent wait',
    () async {
      final creditsWaiter = tracker.waitForNextPurchaseUpdate(
        productId: 'credits',
        timeout: const Duration(milliseconds: 500),
      );

      await expectLater(
        tracker.waitForNextPurchaseUpdate(
          productId: 'sub.monthly',
          timeout: const Duration(milliseconds: 500),
        ),
        throwsA(
          isA<StateError>().having(
            (error) => error.message,
            'message',
            contains('Already waiting'),
          ),
        ),
      );

      final credits = _buildPurchase(
        productId: 'credits',
        verificationData: 'token_concurrent_wait',
        purchaseId: 'purchase_concurrent_wait',
      );
      tracker.handlePurchaseUpdates([credits]);

      expect(await creditsWaiter, same(credits));
    },
  );

  test(
    'waitForNextPurchaseUpdate ignores cached purchases by default',
    () async {
      tracker.handlePurchaseUpdates([
        _buildPurchase(
          productId: 'credits',
          verificationData: 'token_cached',
          purchaseId: 'purchase_cached',
        ),
      ]);

      await expectLater(
        tracker.waitForNextPurchaseUpdate(
          productId: 'credits',
          timeout: const Duration(milliseconds: 10),
        ),
        throwsA(isA<TimeoutException>()),
      );
    },
  );

  test(
    'waitForNextPurchaseUpdate accepts updates received after reset',
    () async {
      tracker.resetSyncFlag();
      tracker.handlePurchaseUpdates([
        _buildPurchase(
          productId: 'credits',
          verificationData: 'token_after_reset',
          purchaseId: 'purchase_after_reset',
        ),
      ]);

      final result = await tracker.waitForNextPurchaseUpdate(
        productId: 'credits',
        timeout: const Duration(milliseconds: 10),
      );

      expect(result?.productID, 'credits');
    },
  );

  test(
    'waitForNextPurchaseUpdate can return cached purchase for restore',
    () async {
      tracker.handlePurchaseUpdates([
        _buildPurchase(
          productId: 'credits',
          verificationData: 'token_cached_restore',
          purchaseId: 'purchase_cached_restore',
          status: PurchaseStatus.restored,
        ),
      ]);

      final result = await tracker.waitForNextPurchaseUpdate(
        productId: 'credits',
        includeExisting: true,
        timeout: const Duration(milliseconds: 10),
      );

      expect(result?.productID, 'credits');
    },
  );

  test(
    'waitForNextPurchaseUpdate throws TimeoutException on timeout',
    () async {
      await expectLater(
        tracker.waitForNextPurchaseUpdate(
          timeout: const Duration(milliseconds: 10),
        ),
        throwsA(isA<TimeoutException>()),
      );
    },
  );
}
