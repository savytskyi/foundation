// lib/repositories/subscription_repository.dart

import 'package:flutter/services.dart' show PlatformException;
import 'package:flutter_app/config/app_constants.dart';
import 'package:flutter_app/models/payment_method_model.dart'
    show PaymentMethod, PaymentMethodType;
import 'package:flutter_app/models/subscription_model.dart';
import 'package:flutter_app/models/subscription_plan_model.dart';
import 'package:flutter_app/services/api_client.dart';
import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_app/services/attribution_service.dart';
import 'package:flutter_app/services/iap/accept_native_offer.dart';
import 'package:flutter_app/services/iap/purchase_not_completed.dart';
import 'package:flutter_app/services/iap_service.dart';
import 'package:flutter_app/services/payment_request_ids.dart';
import 'package:flutter_app/services/session_storage.dart';
import 'package:flutter_app/services/stripe_service.dart';
import 'package:flutter_app/services/subscription_sync_service.dart'
    show SubscriptionSyncService;
import 'package:flutter_app/utils/app_analytics.dart';
import 'package:flutter_app/utils/app_logger.dart';
import 'package:in_app_purchase/in_app_purchase.dart';

enum SubscriptionResource { subscriptions, plans, paymentMethods }

/// Everything the subscription and payment screens show.
class UserSubscriptionData {
  final List<Subscription> subscriptions;
  final List<SubscriptionPlan> plans;
  final List<PaymentMethod> paymentMethods;

  /// Subscriptions that the store reported during this load.
  final List<Subscription> syncResult;
  final Set<SubscriptionResource> pending;
  final Map<SubscriptionResource, String> errors;

  const UserSubscriptionData({
    required this.subscriptions,
    required this.plans,
    required this.paymentMethods,
    this.syncResult = const [],
    this.pending = const {},
    this.errors = const {},
  });
}

class SubscriptionRepository {
  static const retryCardAttachmentCode = 'CARD_ATTACHMENT_PENDING';
  // Services
  final IAPService _iapService;

  IAPService get iapService => _iapService;

  final StripeService _stripeService;
  final SubscriptionSyncService _syncService;
  final ApiClient _apiClient;
  final String _stripePublishableKey;
  final SessionStorage _sessionStorage = SessionStorage.instance;
  ({int generation, String userId, String methodId})? _confirmedCard;

  // Store loaded IAP products
  List<ProductDetails> _iapProducts = [];

  SubscriptionRepository({
    required ApiClient apiClient,
    IAPService? iapService,
    StripeService? stripeService,
    SubscriptionSyncService? syncService,
    String stripePublishableKey = APIKeys.stripePublishableKey,
  }) : _apiClient = apiClient,
       _stripePublishableKey = stripePublishableKey,
       _iapService = iapService ?? IAPService(),
       _stripeService = stripeService ?? StripeService(),
       _syncService =
           syncService ??
           SubscriptionSyncService(
             apiClient: apiClient,
             iapService: iapService,
           );

  Future<StripePaymentResult?> _confirmStripeSubscriptionPayment({
    required String? clientSecret,
    required String? paymentIntentStatus,
    required String paymentMethodId,
  }) async {
    if (paymentIntentStatus == 'requires_payment_method') {
      throw Exception(
        'Payment method failed. Please update your payment method.',
      );
    }

    if (paymentIntentStatus == 'processing') {
      throw const PurchaseNotCompleted.pending();
    }
    if (clientSecret == null || clientSecret.isEmpty) {
      return null;
    }

    if (paymentIntentStatus == 'succeeded') {
      return null;
    }

    final result = await _stripeService.confirmPaymentIntent(
      clientSecret: clientSecret,
      paymentMethodId: paymentMethodId,
    );

    if (result.status == StripeResultStatus.processing) {
      throw const PurchaseNotCompleted.pending();
    }
    if (result.status != StripeResultStatus.success) {
      if (result.status == StripeResultStatus.canceled) {
        throw const PurchaseNotCompleted.canceled();
      }
      throw Exception(result.error ?? 'The payment could not be confirmed');
    }
    return result;
  }

  // Check if IAP is available on the current platform
  bool get isIAPAvailable => iapService.isAvailable;

  // Check if Stripe is available on the current platform
  bool get isStripeAvailable =>
      _stripeService.isAvailable && _stripePublishableKey.trim().isNotEmpty;

  // Provide access to loaded IAP products
  List<ProductDetails> get iapProducts => _iapProducts;

  // Initialize payment services
  Future<void> initializePaymentServices() async {
    // Initialize the IAP service
    await iapService.initialize();

    // Initialize the sync service
    await _syncService.initialize();

    // Initialize Stripe if available
    if (isStripeAvailable) {
      await _stripeService.initialize(_stripePublishableKey);
    }
  }

  // Trigger a manual sync with the backend
  Future<List<Subscription>> syncSubscriptions() async {
    AppLogger.logDebug(
      'SubscriptionRepository.syncSubscriptions',
      message: 'Sync subscriptions called',
    );
    if (isIAPAvailable) await _syncService.syncSubscriptions();
    return getUserSubscriptions();
  }

  // Get subscription plans with associated IAP product details
  Future<List<SubscriptionPlan>> getSubscriptionPlans() =>
      _loadAvailablePlans();

  Future<List<SubscriptionPlan>> _fetchSubscriptionPlans() async {
    try {
      final response = await _apiClient.get('/api/subscriptions/plans/');
      final planData = expectList(response);

      return planData.map((data) => SubscriptionPlan.fromJson(data)).toList();
    } catch (e) {
      AppLogger.logError('SubscriptionRepository.getSubscriptionPlans', e);
      throw ApiException.wrap('Failed to get subscription plans', e);
    }
  }

  // Get user subscriptions
  Future<List<Subscription>> getUserSubscriptions() async {
    try {
      final response = await _apiClient.get(
        '/api/subscriptions/user-subscriptions/?includeManageable=true',
      );
      final subscriptionData = expectList(response);

      return subscriptionData
          .map((data) => Subscription.fromJson(data))
          .toList();
    } catch (e) {
      AppLogger.logError('SubscriptionRepository.getUserSubscriptions', e);
      throw ApiException.wrap('Failed to get user subscriptions', e);
    }
  }

  // Get subscription details
  Future<Subscription> getSubscriptionDetails(String subscriptionId) async {
    try {
      final response = await _apiClient.get(
        '/api/subscriptions/$subscriptionId/',
      );
      return Subscription.fromJson(expectMap(response));
    } catch (e) {
      AppLogger.logError('SubscriptionRepository.getSubscriptionDetails', e);
      throw ApiException.wrap('Failed to get subscription details', e);
    }
  }

  // Create a new subscription
  Future<void> createSubscription({
    required String userId,
    required String planId,
    required String paymentMethodId,
    required PaymentMethodType paymentMethodType,
    int? offerRevision,
    ProductDetails? displayedOffer,
  }) async {
    try {
      final generation = iapService.accountGeneration;
      await AttributionService().syncToBackend(_apiClient);
      if (generation != iapService.accountGeneration) {
        throw const PurchaseNotCompleted.canceled();
      }

      if (paymentMethodType == PaymentMethodType.iap) {
        await _createIAPSubscription(
          userId,
          planId,
          offerRevision,
          displayedOffer,
        );
      } else {
        await _createStripeSubscription(
          userId,
          planId,
          paymentMethodId,
          offerRevision,
        );
      }
    } on PurchaseNotCompleted {
      rethrow;
    } catch (e) {
      AppLogger.logError('SubscriptionRepository.createSubscription', e);
      throw ApiException.wrap('Failed to create subscription', e);
    }
  }

  // Create a Stripe subscription
  Future<Subscription> _createStripeSubscription(
    String userId,
    String planId,
    String paymentMethodId,
    int? offerRevision,
  ) async {
    final attempt = ['subscription', userId, planId, paymentMethodId];
    final generation = _sessionStorage.generation;
    final Map<String, dynamic> response;
    try {
      final requestId = await PaymentRequestIds.forAttempt(attempt);
      final attribution = AttributionService().syncPayload;
      _sessionStorage.check(generation);
      final answer = await _apiClient.post(
        '/api/subscriptions/create-stripe-subscription/',
        data: {
          'planId': planId,
          if (offerRevision != null) 'offerRevision': offerRevision,
          'paymentMethodId': paymentMethodId,
          'requestId': requestId,
          if (attribution.isNotEmpty) 'attribution': attribution,
        },
      );
      response = expectMap(answer);
    } catch (e) {
      if (PaymentRequestIds.isDefinitive(e)) {
        await PaymentRequestIds.clear(attempt);
      }
      rethrow;
    }

    var subscription = Subscription.fromJson(
      expectMap(response['subscription']),
    );
    final paymentIntentStatus = response['paymentIntentStatus'] as String?;
    if (paymentIntentStatus == 'requires_payment_method') {
      await PaymentRequestIds.clear(attempt);
    }
    final confirmation = await _confirmStripeSubscriptionPayment(
      clientSecret: response['paymentIntentClientSecret'] as String?,
      paymentIntentStatus: paymentIntentStatus,
      paymentMethodId: paymentMethodId,
    );
    _sessionStorage.check(generation);
    if (!subscription.isEntitled) {
      subscription = await getSubscriptionDetails(subscription.id);
    }
    if (!subscription.isEntitled) {
      throw const PurchaseNotCompleted.pending();
    }
    await PaymentRequestIds.clear(attempt);

    final paidInvoice = response['paidInvoiceAmount'];
    final invoiceAmount = paidInvoice is Map
        ? paidInvoice['amountCents']
        : null;
    final invoiceCurrency = paidInvoice is Map ? paidInvoice['currency'] : null;
    final amount = confirmation?.paidAmountCents ?? invoiceAmount;
    final currency = confirmation?.paidAmountCents != null
        ? confirmation?.paidCurrency
        : invoiceCurrency;
    // Repeated requests, reactivations and plan changes are not new sales.
    if (response['subscriptionAction'] == 'created' &&
        !subscription.isTrialing &&
        amount is int &&
        amount > 0 &&
        currency is String &&
        RegExp(r'^[A-Z]{3}$').hasMatch(currency)) {
      await AppAnalytics().trackPurchaseCompleted(
        productId: subscription.plan?.id ?? subscription.planId,
        productName: subscription.plan?.name ?? subscription.planName,
        purchaseKind: 'subscription',
        provider: 'stripe',
        priceCents: amount,
        currency: currency,
        duration: subscription.plan?.interval.toLowerCase(),
        planId: subscription.plan?.id ?? subscription.planId,
        subscriptionId: subscription.id,
        providerProductId: subscription.plan?.stripePriceId,
      );
    }

    return subscription;
  }

  // Create an IAP subscription
  Future<void> _createIAPSubscription(
    String userId,
    String planId,
    int? offerRevision,
    ProductDetails? displayedOffer,
  ) async {
    if (!isIAPAvailable) {
      throw Exception('In-app purchases are not available on this platform');
    }

    // Find the plan to get the IAP product ID
    final generation = iapService.accountGeneration;
    final plans = await getSubscriptionPlans();
    final planOpt = plans.where((p) => p.id == planId).toList();
    if (planOpt.isEmpty) {
      throw Exception('Plan not found');
    }

    final plan = planOpt.first;
    final iapProductId = plan.iapProductId;

    if (iapProductId == null || iapProductId.isEmpty) {
      throw Exception('No IAP product ID found for this plan');
    }

    // Make the purchase - the result will come through the purchase stream
    try {
      if (generation != iapService.accountGeneration) {
        throw const PurchaseNotCompleted.canceled();
      }
      final attemptId = await acceptNativeOffer(
        _apiClient,
        catalogId: planId,
        storeSku: displayedOffer?.id ?? iapProductId,
        subscription: true,
        revision: offerRevision,
        displayedOffer: displayedOffer,
      );
      if (generation != iapService.accountGeneration) {
        throw const PurchaseNotCompleted.canceled();
      }
      await iapService.purchaseSubscription(
        iapProductId,
        userId,
        attemptId: attemptId,
        displayedOffer: displayedOffer,
      );
      final purchase = await iapService.waitForPurchase(iapProductId);
      if (generation != iapService.accountGeneration) {
        throw const PurchaseNotCompleted.canceled();
      }
      await _syncService.syncPurchase(purchase, subscription: true);
      // The API emits paid analytics from verified order amounts after reconciliation.
    } on PlatformException catch (e) {
      if (generation != iapService.accountGeneration) {
        throw const PurchaseNotCompleted.canceled();
      }
      if (isAlreadyOwnedError(e)) {
        // Paid before, but not known to the server yet.
        await _syncService.recoverOwnedPurchase(iapProductId);
      } else {
        AppLogger.logError('SubscriptionRepository.purchaseSubscription', e);
        throw Exception('Purchase failed: ${e.message}');
      }
    }
  }

  /// Finds purchases made earlier, on this or another device.
  Future<void> restorePurchases(String userId) async {
    if (!isIAPAvailable) {
      throw Exception('The store is not available. Please try again later.');
    }
    await iapService.restorePurchases(userId);
    await _syncService.syncSubscriptions(reportNotOwned: true);
  }

  // Cancel subscription (Stripe only, because IAPs should be canceled in the store)
  Future<Subscription> cancelSubscription(String subscriptionId) async {
    try {
      final response = await _apiClient.post(
        '/api/subscriptions/cancel-subscription/',
        data: {'subscriptionId': subscriptionId},
      );
      return Subscription.fromJson(expectMap(response));
    } catch (e) {
      AppLogger.logError('SubscriptionRepository.cancelSubscription', e);
      throw ApiException.wrap('Failed to cancel subscription', e);
    }
  }

  // Get user payment methods
  Future<List<PaymentMethod>> getUserPaymentMethods(String userId) async {
    try {
      final response = await _apiClient.get('/api/payments/payment-methods/');
      final paymentData = expectList(response);

      return paymentData.map((data) => PaymentMethod.fromJson(data)).toList();
    } catch (e) {
      AppLogger.logError('SubscriptionRepository.getUserPaymentMethods', e);
      throw ApiException.wrap('Failed to get payment methods', e);
    }
  }

  Future<UserSubscriptionData> loadUserSubscriptionData({
    bool shouldSync = false,
    void Function(UserSubscriptionData)? onProgress,
  }) async {
    List<Subscription> subscriptions = [];
    List<SubscriptionPlan> plans = [];
    List<PaymentMethod> paymentMethods = [];
    List<Subscription> syncResult = [];
    final pending = SubscriptionResource.values.toSet();
    final errors = <SubscriptionResource, String>{};
    UserSubscriptionData snapshot() => UserSubscriptionData(
      subscriptions: subscriptions,
      plans: plans,
      paymentMethods: paymentMethods,
      syncResult: syncResult,
      pending: Set.unmodifiable(pending),
      errors: Map.unmodifiable(errors),
    );

    Future<void> load(
      SubscriptionResource resource,
      Future<void> Function() task,
    ) async {
      try {
        await task();
      } catch (error) {
        errors[resource] = describeError(error);
      }
      pending.remove(resource);
      onProgress?.call(snapshot());
    }

    final subscriptionLoad = load(SubscriptionResource.subscriptions, () async {
      subscriptions = await getUserSubscriptions();
    });
    final cardsLoad = load(SubscriptionResource.paymentMethods, () async {
      paymentMethods = await getUserPaymentMethods('');
    });
    final plansLoad = load(SubscriptionResource.plans, () async {
      plans = await _loadAvailablePlans();
    });
    await Future.wait([subscriptionLoad, cardsLoad, plansLoad]);

    // A store outage leaves the independently loaded server state available.
    if (shouldSync &&
        isIAPAvailable &&
        !errors.containsKey(SubscriptionResource.plans)) {
      try {
        syncResult = await _syncService.syncSubscriptions();
        subscriptions = await getUserSubscriptions();
        errors.remove(SubscriptionResource.subscriptions);
      } catch (error) {
        AppLogger.logError(
          'SubscriptionRepository.loadUserSubscriptionData.sync',
          error,
        );
      }
    }
    return snapshot();
  }

  int _planReads = 0;

  Future<List<SubscriptionPlan>> _loadAvailablePlans() async {
    final read = ++_planReads;
    final generation = iapService.accountGeneration;
    final plans = await _fetchSubscriptionPlans();
    final ids = plans
        .map((plan) => plan.iapProductId?.trim())
        .whereType<String>()
        .where((id) => id.isNotEmpty)
        .toSet();
    final products = isIAPAvailable && ids.isNotEmpty
        ? await iapService.loadProducts(ids)
        : <ProductDetails>[];
    if (read == _planReads && generation == iapService.accountGeneration) {
      _syncService.setSubscriptionProductIds(ids);
      iapService.setSubscriptionProductIds(ids);
      _iapProducts = products;
    }
    return _withStoreDetails(plans, products);
  }

  List<SubscriptionPlan> _withStoreDetails(
    List<SubscriptionPlan> plans,
    List<ProductDetails> products,
  ) {
    final byId = {for (final product in products) product.id: product};
    return plans.map((plan) {
      final product = byId[plan.iapProductId?.trim()];
      return product == null ? plan : plan.copyWithIAPDetails(product);
    }).toList();
  }

  // Create a Stripe setup intent for adding payment methods
  Future<String> createSetupIntent() async {
    try {
      final response = expectMap(
        await _apiClient.post('/api/payments/create-setup-intent/'),
      );
      final clientSecret = response['clientSecret'];
      if (clientSecret is! String || clientSecret.isEmpty) {
        throw Exception('Invalid setup intent response');
      }
      return clientSecret;
    } catch (e) {
      AppLogger.logError('SubscriptionRepository.createSetupIntent', e);
      throw ApiException.wrap('Failed to create setup intent', e);
    }
  }

  // Add payment method using Stripe's UI
  Future<PaymentMethod> addPaymentMethodWithUI({
    required String userId,
    bool isDefault = false,
    bool reuseConfirmedCard = true,
  }) async {
    if (!isStripeAvailable) {
      throw Exception('Stripe is not available on this platform');
    }

    final generation = _sessionStorage.generation;
    if (!reuseConfirmedCard) _confirmedCard = null;
    try {
      final saved = _confirmedCard;
      final methodId =
          saved?.generation == generation && saved?.userId == userId
          ? saved!.methodId
          : await _confirmNewCard(generation);
      if (_sessionStorage.generation != generation) {
        throw const ApiException('The session has changed.', statusCode: -1);
      }
      _confirmedCard = (
        generation: generation,
        userId: userId,
        methodId: methodId,
      );
      final method = await addPaymentMethod(
        userId: userId,
        paymentMethodId: methodId,
        isDefault: isDefault,
      );
      _confirmedCard = null;
      return method;
    } catch (e) {
      if (e is ApiException &&
          e.statusCode != -1 &&
          !e.isTemporary &&
          _confirmedCard?.generation == generation) {
        _confirmedCard = null;
      }
      AppLogger.logError('SubscriptionRepository.addPaymentMethod', e);
      final error = ApiException.wrap('Failed to add payment method', e);
      final pending = _confirmedCard;
      if (pending?.generation == generation &&
          pending?.userId == userId &&
          _sessionStorage.generation == generation) {
        throw ApiException(
          error.message,
          statusCode: error.statusCode,
          code: retryCardAttachmentCode,
        );
      }
      throw error;
    }
  }

  Future<String> _confirmNewCard(int generation) async {
    final initialized = await _stripeService.initialize(_stripePublishableKey);
    if (!initialized) {
      throw Exception('Stripe could not be initialized on this platform');
    }
    if (_sessionStorage.generation != generation) {
      throw const ApiException('The session has changed.', statusCode: -1);
    }
    final clientSecret = await createSetupIntent();
    _sessionStorage.check(generation);
    final result = await _stripeService.confirmSetupIntent(
      clientSecret: clientSecret,
    );
    if (result.status != StripeResultStatus.success) {
      throw Exception(result.error ?? 'Card setup did not complete.');
    }
    final methodId = result.paymentMethodId;
    if (methodId == null || methodId.trim().isEmpty) {
      throw Exception('Stripe did not return a payment method');
    }
    return methodId;
  }

  // Add payment method manually
  Future<PaymentMethod> addPaymentMethod({
    required String userId,
    required String paymentMethodId,
    bool isDefault = false,
  }) async {
    try {
      final response = await _apiClient.post(
        '/api/payments/add-payment-method/',
        data: {'paymentMethodId': paymentMethodId, 'makeDefault': isDefault},
      );

      return PaymentMethod.fromJson(expectMap(response));
    } catch (e) {
      AppLogger.logError('SubscriptionRepository.addPaymentMethod', e);
      throw ApiException.wrap('Failed to add payment method', e);
    }
  }

  // Set default payment method
  Future<void> setDefaultPaymentMethod(String paymentMethodId) async {
    try {
      await _apiClient.post(
        '/api/payments/payment-methods/$paymentMethodId/set-default',
      );
    } catch (e) {
      AppLogger.logError('SubscriptionRepository.setDefaultPaymentMethod', e);
      throw ApiException.wrap('Failed to set default payment method', e);
    }
  }

  // Remove payment method
  Future<void> removePaymentMethod(String paymentMethodId) async {
    try {
      await _apiClient.delete(
        '/api/payments/payment-methods/$paymentMethodId/',
      );
    } catch (e) {
      AppLogger.logError('SubscriptionRepository.removePaymentMethod', e);
      throw ApiException.wrap('Failed to remove payment method', e);
    }
  }
}
