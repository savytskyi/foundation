// ignore_for_file: implementation_imports

import 'package:flutter/foundation.dart';
import 'package:flutter_app/services/iap/apple_storekit2_client.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:in_app_purchase/in_app_purchase.dart';
import 'package:in_app_purchase_platform_interface/in_app_purchase_platform_interface.dart';
import 'package:in_app_purchase_storekit/in_app_purchase_storekit.dart';
import 'package:in_app_purchase_storekit/src/in_app_purchase_apis.dart'
    as storekit_apis;
import 'package:in_app_purchase_storekit/src/sk2_pigeon.g.dart';

class FakeInAppPurchase2Api extends InAppPurchase2API {
  List<SK2TransactionMessage> transactionMessages = [];
  Object? transactionError;
  Object? syncError;
  int transactionsCallCount = 0;
  int syncCallCount = 0;

  @override
  Future<List<SK2TransactionMessage>> transactions() async {
    transactionsCallCount += 1;
    final error = transactionError;
    if (error != null) {
      throw error;
    }
    return transactionMessages;
  }

  @override
  Future<void> sync() async {
    syncCallCount += 1;
    final error = syncError;
    if (error != null) {
      throw error;
    }
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late FakeInAppPurchase2Api fakeApi;
  late InAppPurchaseAppleStoreKit2Client client;
  late InAppPurchase2API originalApi2;
  TargetPlatform? originalTargetPlatformOverride;
  InAppPurchasePlatformAddition? originalPlatformAddition;

  setUp(() {
    originalApi2 = storekit_apis.hostApi2;
    originalTargetPlatformOverride = debugDefaultTargetPlatformOverride;
    originalPlatformAddition = InAppPurchasePlatformAddition.instance;
    debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
    fakeApi = FakeInAppPurchase2Api();
    client = InAppPurchaseAppleStoreKit2Client();
    storekit_apis.setInAppPurchaseHostApis(api2: fakeApi);
    InAppPurchaseStoreKitPlatform.registerPlatform();
    InAppPurchase.instance;
  });

  tearDown(() {
    storekit_apis.setInAppPurchaseHostApis(api2: originalApi2);
    InAppPurchasePlatformAddition.instance = originalPlatformAddition;
    debugDefaultTargetPlatformOverride = originalTargetPlatformOverride;
  });

  test('enableStoreKit2 delegates to StoreKit and reports success', () async {
    final result = await client.enableStoreKit2();

    expect(result, isTrue);
  });

  test('syncStore delegates to the StoreKit 2 sync API', () async {
    await client.syncStore();

    expect(fakeApi.syncCallCount, 1);
  });

  test('syncStore propagates StoreKit sync failures', () {
    fakeApi.syncError = StateError('sync unavailable');

    expect(
      client.syncStore(),
      throwsA(
        isA<StateError>().having(
          (error) => error.message,
          'message',
          'sync unavailable',
        ),
      ),
    );
  });

  test(
    'getTransactions maps StoreKit 2 transactions into sync model',
    () async {
      fakeApi.transactionMessages = [
        SK2TransactionMessage(
          id: 42,
          originalId: 7,
          productId: 'sub.monthly',
          purchaseDate: ' 2026-06-01T10:15:30.000Z ',
          expirationDate: '2026-07-01T10:15:30.000Z',
          appAccountToken: ' user-123 ',
          receiptData: 'jws',
          jsonRepresentation: '{}',
          status: SK2PurchaseStatusMessage.purchased,
        ),
        SK2TransactionMessage(
          id: 100,
          originalId: 100,
          productId: 'credits',
          purchaseDate: 'not-a-date',
          expirationDate: '   ',
          appAccountToken: ' ',
          status: SK2PurchaseStatusMessage.purchased,
        ),
      ];

      final transactions = await client.getTransactions();

      expect(fakeApi.transactionsCallCount, 1);
      expect(transactions, hasLength(2));

      expect(transactions.first.transactionId, '42');
      expect(transactions.first.originalTransactionId, '7');
      expect(transactions.first.productId, 'sub.monthly');
      expect(
        transactions.first.purchaseDate,
        DateTime.parse('2026-06-01T10:15:30.000Z'),
      );
      expect(
        transactions.first.expirationDate,
        DateTime.parse('2026-07-01T10:15:30.000Z'),
      );
      expect(transactions.first.appAccountToken, 'user-123');

      expect(transactions.last.transactionId, '100');
      expect(transactions.last.purchaseDate, isNull);
      expect(transactions.last.expirationDate, isNull);
      expect(transactions.last.appAccountToken, isNull);
    },
  );

  test('getTransactions propagates StoreKit transaction fetch failures', () {
    fakeApi.transactionError = StateError('store unavailable');

    expect(
      client.getTransactions(),
      throwsA(
        isA<StateError>().having(
          (error) => error.message,
          'message',
          'store unavailable',
        ),
      ),
    );
  });
}
