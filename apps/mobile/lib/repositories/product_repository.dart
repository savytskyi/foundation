// lib/repositories/product_repository.dart
import 'package:flutter/services.dart';
import 'package:flutter_app/config/app_constants.dart';
import 'package:flutter_app/models/payment_method_model.dart';
import 'package:flutter_app/models/product_model.dart';
import 'package:flutter_app/services/api_client.dart';
import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_app/services/attribution_service.dart';
import 'package:flutter_app/services/iap/accept_native_offer.dart';
import 'package:flutter_app/services/iap/purchase_not_completed.dart';
import 'package:flutter_app/services/iap_service.dart';
import 'package:flutter_app/services/payment_request_ids.dart';
import 'package:flutter_app/services/stripe_service.dart';
import 'package:flutter_app/services/subscription_sync_service.dart';
import 'package:flutter_app/utils/app_analytics.dart';
import 'package:flutter_app/utils/app_logger.dart';
import 'package:flutter_app/utils/platform_helpers.dart';
import 'package:in_app_purchase/in_app_purchase.dart';
import 'package:flutter_stripe/flutter_stripe.dart' as stripe;

class ProductRepository {
  final IAPService _iapService;
  final StripeService _stripeService = StripeService();
  final ApiClient _apiClient;
  final SubscriptionSyncService _syncService;

  IAPService get iapService => _iapService;
  StripeService get stripeService => _stripeService;
  SubscriptionSyncService get syncService => _syncService;

  int _catalogRequest = 0;
  final String _stripePublishableKey;

  ProductRepository({
    required ApiClient apiClient,
    IAPService? iapService,
    SubscriptionSyncService? syncService,
    String stripePublishableKey = APIKeys.stripePublishableKey,
  }) : _iapService = iapService ?? IAPService(),
       _apiClient = apiClient,
       _stripePublishableKey = stripePublishableKey,
       _syncService =
           syncService ??
           SubscriptionSyncService(
             apiClient: apiClient,
             iapService: iapService,
           );

  // Check if IAP is available on the current platform
  bool get isIAPAvailable => iapService.isAvailable;

  // Check if Stripe is available on the current platform
  bool get isStripeAvailable =>
      stripeService.isAvailable && _stripePublishableKey.trim().isNotEmpty;

  // Initialize store services
  Future<void> initializeProductServices() async {
    // Initialize the IAP service
    await iapService.initialize();
    await syncService.initialize();

    final generation = iapService.accountGeneration;
    final subscriptionProductIds = await _loadSubscriptionProductIds();
    if (subscriptionProductIds != null &&
        generation == iapService.accountGeneration) {
      iapService.setSubscriptionProductIds(subscriptionProductIds);
      syncService.setSubscriptionProductIds(subscriptionProductIds);
    }

    // Initialize Stripe if available
    if (isStripeAvailable) {
      await stripeService.initialize(_stripePublishableKey);
    }
  }

  // Get store products with associated IAP product details
  Future<List<Product>> getProducts() async {
    try {
      final generation = iapService.accountGeneration;
      final request = ++_catalogRequest;
      final response = await _apiClient.get('/api/products/');
      final products = expectList(
        response,
      ).map((data) => Product.fromJson(data)).toList();
      final ids = products
          .map((product) => product.iapProductId)
          .whereType<String>()
          .toSet();
      final details = !isIAPAvailable || ids.isEmpty
          ? <ProductDetails>[]
          : await iapService.loadProducts(ids);
      if (generation == iapService.accountGeneration &&
          request == _catalogRequest) {
        iapService.setConsumableProductIds(
          products
              .where((product) => product.isConsumable)
              .map((product) => product.iapProductId)
              .whereType<String>(),
        );
      }
      final byId = {for (final detail in details) detail.id: detail};
      var hasSavedCard = false;
      if (isStripeAvailable &&
          products.any(
            (product) =>
                !product.isOwned &&
                product.stripeProductId != null &&
                !byId.containsKey(product.iapProductId),
          )) {
        try {
          hasSavedCard = _selectStripeCard(await _getPaymentMethods()) != null;
        } catch (error) {
          AppLogger.logError('ProductRepository.getPaymentMethods', error);
        }
      }
      return products
          .map(
            (product) => product.copyWithIAPDetails(
              byId[product.iapProductId],
              stripeCheckoutAvailable:
                  hasSavedCard && product.stripeProductId != null,
            ),
          )
          .toList();
    } catch (e) {
      AppLogger.logError('ProductRepository.getProducts', e);
      throw ApiException.wrap('Failed to get store products', e);
    }
  }

  PaymentMethod? _selectStripeCard(List<PaymentMethod> methods) {
    final cards = methods
        .where(
          (method) =>
              method.type == PaymentMethodType.stripe &&
              (method.stripePaymentMethodId?.isNotEmpty ?? false),
        )
        .toList();
    return cards.isEmpty
        ? null
        : cards.firstWhere((card) => card.isDefault, orElse: () => cards.first);
  }

  // Get user credits
  Future<int> getUserCredits(String userId) async {
    try {
      final response = expectMap(await _apiClient.get('/api/users/credits/'));
      return (response['credits'] as num).toInt();
    } catch (e) {
      AppLogger.logError('ProductRepository.getUserCredits', e);
      throw ApiException.wrap('Failed to get user credits', e);
    }
  }

  // Check if user has purchased premium pack
  Future<bool> hasUserPurchasedPremiumPack(String userId) async {
    try {
      final response = expectMap(
        await _apiClient.get('/api/users/premium-pack/'),
      );
      return response['hasPremiumPack'] as bool;
    } catch (e) {
      AppLogger.logError('ProductRepository.hasUserPurchasedPremiumPack', e);
      throw ApiException.wrap('Failed to check premium pack status', e);
    }
  }

  Future<List<PaymentMethod>> _getPaymentMethods() async {
    final response = await _apiClient.get('/api/payments/payment-methods/');
    return expectList(
      response,
    ).map((data) => PaymentMethod.fromJson(expectMap(data))).toList();
  }

  Future<Set<String>?> _loadSubscriptionProductIds() async {
    try {
      final response = await _apiClient.get('/api/subscriptions/plans/');
      return expectList(response)
          .map((plan) {
            if (plan is Map) {
              final platformProductId = PlatformHelper.isAndroid
                  ? plan['googleProductId']
                  : plan['appleProductId'];

              if (platformProductId is String) {
                return platformProductId.trim();
              }
            }
            return null;
          })
          .whereType<String>()
          .where((id) => id.isNotEmpty)
          .toSet();
    } catch (e) {
      AppLogger.logError('ProductRepository._loadSubscriptionProductIds', e);
      return null;
    }
  }

  Future<void> handleStripeNextAction(String clientSecret) async {
    await stripe.Stripe.instance.handleNextAction(clientSecret);
  }

  Map<String, dynamic> _asMap(dynamic value) {
    if (value is Map<String, dynamic>) {
      return value;
    }

    if (value is Map) {
      return Map<String, dynamic>.from(value);
    }

    return {};
  }

  String? _readString(dynamic value) {
    if (value is String) {
      final trimmed = value.trim();
      if (trimmed.isNotEmpty) {
        return trimmed;
      }
    }

    return null;
  }

  String? _stripePurchaseId(dynamic response) {
    final responseMap = _asMap(response);
    final purchaseMap = _asMap(responseMap['purchase']);
    return _readString(purchaseMap['id']);
  }

  Future<dynamic> _finalizeStripePurchase(String purchaseId) async {
    return await _apiClient.post(
      '/api/products/finalize-stripe-purchase/',
      data: {'purchaseId': purchaseId},
    );
  }

  void _ensureStripePurchaseFulfilled(dynamic response) {
    final responseMap = _asMap(response);
    final purchaseMap = _asMap(responseMap['purchase']);
    final purchaseStatus = _readString(purchaseMap['status']);
    final paymentIntentStatus = _readString(responseMap['paymentIntentStatus']);

    if (purchaseStatus == 'SUCCEEDED' &&
        purchaseMap['awaitingFulfillment'] != true &&
        purchaseMap['paymentAccessRevoked'] != true) {
      return;
    }

    if (paymentIntentStatus == 'requires_payment_method') {
      throw Exception(
        'Payment method failed. Please update your payment method.',
      );
    }

    if (paymentIntentStatus == 'processing' ||
        purchaseMap['awaitingFulfillment'] == true) {
      throw const PurchaseNotCompleted.pending();
    }

    if (paymentIntentStatus != null && paymentIntentStatus != 'succeeded') {
      throw Exception(
        'Payment is not complete yet. Current status: $paymentIntentStatus.',
      );
    }

    throw Exception('Purchase was not fulfilled by the server.');
  }

  // Purchase a product
  Future<void> purchaseProduct({
    required String userId,
    required Product product,
  }) async {
    try {
      final generation = iapService.accountGeneration;
      await AttributionService().syncToBackend(_apiClient);
      if (generation != iapService.accountGeneration) {
        throw const PurchaseNotCompleted.canceled();
      }

      // Determine payment method based on availability
      if (product.isOwned) throw Exception('You already own this product.');
      if (isIAPAvailable &&
          product.iapProductId != null &&
          product.iapProductDetails != null) {
        await _purchaseWithIAP(userId, product);
      } else if (isStripeAvailable) {
        await _purchaseWithStripe(userId, product);
      } else {
        throw Exception('No payment method available for this product');
      }
    } on PurchaseNotCompleted {
      rethrow;
    } catch (e) {
      AppLogger.logError('ProductRepository.purchaseProduct', e);
      throw ApiException.wrap('Failed to purchase product', e);
    }
  }

  // Purchase with IAP
  Future<void> _purchaseWithIAP(String userId, Product product) async {
    if (!isIAPAvailable || product.iapProductId == null) {
      throw Exception('In-app purchases are not available');
    }

    final generation = iapService.accountGeneration;
    try {
      final attemptId = await acceptNativeOffer(
        _apiClient,
        catalogId: product.id,
        storeSku: product.iapProductId!,
        subscription: false,
        revision: product.offerRevision,
        displayedOffer: product.iapProductDetails,
      );
      if (generation != iapService.accountGeneration) {
        throw const PurchaseNotCompleted.canceled();
      }
      await iapService.purchaseProduct(
        product.iapProductId!,
        userId,
        product.isConsumable, // Use the product's consumable flag
        attemptId: attemptId,
        displayedOffer: product.iapProductDetails,
      );
      final purchase = await iapService.waitForPurchase(product.iapProductId!);
      if (generation != iapService.accountGeneration) {
        throw const PurchaseNotCompleted.canceled();
      }
      await syncService.syncPurchase(purchase, subscription: false);
      // The server reports paid conversions using provider evidence.
    } on PlatformException catch (e) {
      if (generation != iapService.accountGeneration) {
        throw const PurchaseNotCompleted.canceled();
      }
      if (isAlreadyOwnedError(e)) {
        // Paid before, but not known to the server yet.
        await syncService.recoverOwnedPurchase(product.iapProductId!);
      } else {
        throw Exception('Purchase failed: ${e.message}');
      }
    }
  }

  // Purchase with Stripe
  Future<void> _purchaseWithStripe(String userId, Product product) async {
    if (!isStripeAvailable) {
      throw Exception('Stripe payments are not available');
    }

    final selectedPaymentMethod = _selectStripeCard(await _getPaymentMethods());
    final paymentMethodId = selectedPaymentMethod?.stripePaymentMethodId;

    if (paymentMethodId == null || paymentMethodId.isEmpty) {
      throw Exception('No payment method on file. Please add a card first.');
    }

    final attempt = ['product', userId, product.id, paymentMethodId];
    if (product.stripeProductId == null &&
        !await PaymentRequestIds.hasAttempt(attempt)) {
      throw Exception('No payment method available for this product');
    }

    // For one-time purchases with Stripe, we need to:
    // 1. Create a payment intent on the backend
    // 2. Process the payment
    // 3. Backend will handle the fulfillment

    dynamic response;
    try {
      final requestId = await PaymentRequestIds.forAttempt(attempt);
      final attribution = AttributionService().syncPayload;
      response = await _apiClient.post(
        '/api/products/purchase-with-stripe/',
        data: {
          'productId': product.id,
          if (product.offerRevision != null)
            'offerRevision': product.offerRevision,
          if (product.stripeProductId != null)
            'stripeProductId': product.stripeProductId,
          'paymentMethodId': paymentMethodId,
          'requestId': requestId,
          if (attribution.isNotEmpty) 'attribution': attribution,
        },
      );
    } catch (e) {
      if (PaymentRequestIds.isDefinitive(e)) {
        await PaymentRequestIds.clear(attempt);
      }
      rethrow;
    }

    final responseMap = _asMap(response);
    final clientSecret = _readString(responseMap['paymentIntentClientSecret']);
    final paymentIntentStatus = _readString(responseMap['paymentIntentStatus']);
    if (paymentIntentStatus == 'requires_payment_method') {
      await PaymentRequestIds.clear(attempt);
      throw Exception(
        'Payment method failed. Please update your payment method.',
      );
    }
    if (clientSecret != null && paymentIntentStatus == 'requires_action') {
      final purchaseId = _stripePurchaseId(response);
      if (purchaseId == null) {
        throw Exception(
          'Stripe purchase response did not include purchase ID.',
        );
      }

      await handleStripeNextAction(clientSecret);
      response = await _finalizeStripePurchase(purchaseId);
    }

    final finalResponse = _asMap(response);
    final finalPaymentIntentStatus = _readString(
      finalResponse['paymentIntentStatus'],
    );
    final purchase = _asMap(finalResponse['purchase']);
    if (purchase['status'] == 'REFUNDED' ||
        purchase['paymentAccessRevoked'] == true) {
      await PaymentRequestIds.clear(attempt);
      throw Exception(
        'This payment was reversed and the purchase is no longer available.',
      );
    }
    if (finalPaymentIntentStatus == 'requires_payment_method' ||
        finalPaymentIntentStatus == 'canceled') {
      await PaymentRequestIds.clear(attempt);
    }

    _ensureStripePurchaseFulfilled(response);
    await PaymentRequestIds.clear(attempt);

    AppLogger.logSuccess(
      'ProductRepository._purchaseWithStripe',
      message: 'Stripe purchase completed',
    );
    final paid = _asMap(_asMap(response)['purchase']);
    final offer = _asMap(paid['acceptedOffer']);
    final effect = _asMap(offer['effect']);
    await AppAnalytics().trackPurchaseCompleted(
      productId: product.id,
      productName: _readString(offer['name']) ?? product.name,
      purchaseKind: 'one_time',
      provider: 'stripe',
      priceCents: paid['amountCents'] as int? ?? product.priceCents,
      currency: _readString(paid['currency']) ?? product.currency,
      isConsumable: offer['isConsumable'] as bool? ?? product.isConsumable,
      value: effect['grantedCredits'] as int? ?? product.value,
      providerProductId:
          _readString(offer['stripeProductId']) ?? product.stripeProductId,
    );
  }

  // Restore purchases (for IAP)
  Future<void> restorePurchases(String userId) async {
    if (!isIAPAvailable) return;

    try {
      await iapService.restorePurchases(userId);
      await syncService.syncSubscriptions(reportNotOwned: true);
    } on PurchaseNotCompleted {
      rethrow;
    } catch (e) {
      AppLogger.logError('ProductRepository.restorePurchases', e);
      throw ApiException.wrap('Failed to restore purchases', e);
    }
  }
}
