// lib/services/iap/iap_purchase_manager.dart
import 'dart:async';
import 'package:flutter/services.dart' show PlatformException;
import 'package:flutter_app/services/iap/apple_storekit2_client.dart';
import 'package:flutter_app/services/iap/iap_core.dart';
import 'package:flutter_app/services/iap/purchase_not_completed.dart';
import 'package:flutter_app/utils/app_logger.dart';
import 'package:flutter_app/utils/platform_helpers.dart';
import 'package:in_app_purchase_android/in_app_purchase_android.dart';
import 'package:in_app_purchase_android/billing_client_wrappers.dart';
import 'package:in_app_purchase_platform_interface/in_app_purchase_platform_interface.dart';

class IAPPurchaseManager {
  static final IAPPurchaseManager _instance = IAPPurchaseManager._internal();
  factory IAPPurchaseManager() => _instance;
  IAPPurchaseManager._internal();

  final IAPCore _core = IAPCore();
  StreamSubscription<List<PurchaseDetails>>? _subscription;
  Function(List<PurchaseDetails>)? _onPurchaseUpdate;

  void initialize(Function(List<PurchaseDetails>) onPurchaseUpdate) {
    _onPurchaseUpdate = onPurchaseUpdate;
    _subscription?.cancel();

    final Stream<List<PurchaseDetails>> purchaseUpdated =
        _core.inAppPurchase.purchaseStream;
    _subscription = purchaseUpdated.listen(
      _handlePurchaseUpdate,
      onDone: () {
        AppLogger.logDebug('IAP purchase stream closed');
      },
      onError: (error) {
        AppLogger.logDebug('IAP purchase stream error: $error');
      },
    );
  }

  void _handlePurchaseUpdate(List<PurchaseDetails> purchaseDetailsList) {
    AppLogger.logDebug(
      'IAPPurchaseManager received ${purchaseDetailsList.length} purchases',
    );

    _onPurchaseUpdate?.call(purchaseDetailsList);
  }

  Future<void> purchaseSubscription(
    String productId,
    String userId,
    List<ProductDetails> products, {
    String? attemptId,
  }) async {
    if (!_core.isAvailable || !_core.isInitialized) {
      throw Exception('IAP service not available or not initialized');
    }

    final product = products.firstWhere(
      (p) => p.id == productId,
      orElse: () => throw Exception('Product not found: $productId'),
    );

    AppLogger.logDebug('Starting purchase for: $productId');
    await _startPurchase(product, userId, false, attemptId);
  }

  /// Without this check nothing would ever arrive on the purchase stream.
  void _requireStarted(bool started) {
    if (!started) {
      throw Exception('The store could not start the purchase. Try again.');
    }
  }

  Future<void> purchaseProduct(
    String productId,
    String userId,
    bool isConsumable,
    List<ProductDetails> products, {
    String? attemptId,
  }) async {
    if (!_core.isAvailable || !_core.isInitialized) {
      throw Exception('IAP service not available or not initialized');
    }

    final product = products.firstWhere(
      (p) => p.id == productId,
      orElse: () => throw Exception('Product not found: $productId'),
    );

    AppLogger.logDebug(
      'Starting purchase for: $productId (consumable: $isConsumable)',
    );

    await _startPurchase(product, userId, isConsumable, attemptId);
  }

  Future<void> _startPurchase(
    ProductDetails product,
    String userId,
    bool isConsumable,
    String? attemptId,
  ) async {
    if (PlatformHelper.isAndroid && attemptId != null) {
      // The public PurchaseParam omits the profile ID. Use the same billing
      // client and purchase stream with its supported profile parameter.
      final platform =
          InAppPurchasePlatform.instance as InAppPurchaseAndroidPlatform;
      // The pinned plugin exposes its active manager for tests. Reuse it here
      // to avoid a second Play client replacing the existing purchase listener.
      // ignore: invalid_use_of_visible_for_testing_member
      final result = await platform.billingClientManager.runWithClient(
        (client) => client.launchBillingFlow(
          product: product.id,
          offerToken: product is GooglePlayProductDetails
              ? product.offerToken
              : null,
          accountId: userId,
          obfuscatedProfileId: attemptId,
        ),
      );
      if (result.responseCode == BillingResponse.itemAlreadyOwned) {
        throw PlatformException(code: 'itemAlreadyOwned');
      }
      if (result.responseCode == BillingResponse.userCanceled) {
        throw const PurchaseNotCompleted.canceled();
      }
      _requireStarted(result.responseCode == BillingResponse.ok);
      return;
    }

    final purchaseParam = PurchaseParam(
      productDetails: product,
      applicationUserName: attemptId ?? userId,
    );

    // On Android the purchase is consumed only after the server confirmed it.
    // The Apple plugin has no such option and accepts only `true`; there the
    // transaction stays unfinished until [completePurchase].
    _requireStarted(
      isConsumable
          ? await _core.inAppPurchase.buyConsumable(
              purchaseParam: purchaseParam,
              autoConsume: !PlatformHelper.isAndroid,
            )
          : await _core.inAppPurchase.buyNonConsumable(
              purchaseParam: purchaseParam,
            ),
    );
  }

  Future<void> completePurchase(PurchaseDetails purchaseDetails) async {
    await _core.inAppPurchase.completePurchase(purchaseDetails);
  }

  /// Purchases Google Play still holds for this device, including ones paid
  /// while the app was closed. Google does not announce those by itself.
  Future<List<PurchaseDetails>> queryAndroidPurchases() async {
    if (!_core.isAvailable || !_core.isInitialized) return const [];
    final androidAddition = _core.inAppPurchase
        .getPlatformAddition<InAppPurchaseAndroidPlatformAddition>();
    final response = await androidAddition.queryPastPurchases();
    if (response.error != null) {
      throw StateError(response.error!.message);
    }
    return response.pastPurchases;
  }

  Future<void> restorePurchases(String userId) async {
    if (!_core.isAvailable || !_core.isInitialized) return;

    AppLogger.logDebug('Restoring purchases...');
    try {
      if (PlatformHelper.isIOS || PlatformHelper.isMacOS) {
        await AppleStoreKit2Client.instance.syncStore();
      }
      await _core.inAppPurchase.restorePurchases(applicationUserName: userId);
      AppLogger.logDebug('Restore purchases triggered');
    } catch (e) {
      AppLogger.logError('IAPPurchaseManager.restorePurchases', e);
      rethrow;
    }
  }

  void dispose() {
    _subscription?.cancel();
  }
}
