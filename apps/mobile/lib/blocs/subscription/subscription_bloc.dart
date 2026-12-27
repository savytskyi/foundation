import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_app/blocs/subscription/subscription_event.dart';
import 'package:flutter_app/blocs/subscription/subscription_state.dart';
import 'package:flutter_app/models/payment_method_model.dart';
import 'package:flutter_app/models/subscription_plan_model.dart';
import 'package:flutter_app/repositories/subscription_repository.dart';
import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_app/services/iap/purchase_not_completed.dart';
import 'package:flutter_app/services/iap_service.dart';
import 'package:flutter_app/utils/app_logger.dart';
import 'package:in_app_purchase/in_app_purchase.dart';
import 'package:url_launcher/url_launcher.dart';

class SubscriptionBloc extends Bloc<SubscriptionEvent, SubscriptionState> {
  final SubscriptionRepository _subscriptionRepository;
  final UrlLauncherAdapter _urlLauncher;
  String? _lastKnownUserId;
  IAPService? _callbackOwner;
  late final void Function() _subscriptionCallback;

  /// Counts sign-outs and account switches. An answer that was requested
  /// before the latest one must be dropped.
  int _accountChanges = 0;

  int _readSequence = 0;
  int? _activeLoad;
  int _runningActions = 0;
  bool _refreshAfterAction = false;

  SubscriptionBloc({
    required SubscriptionRepository subscriptionRepository,
    UrlLauncherAdapter? urlLauncher,
    IAPService? iapService,
  }) : _subscriptionRepository = subscriptionRepository,
       _urlLauncher = urlLauncher ?? const UrlLauncherAdapter(),
       super(const SubscriptionInitial()) {
    on<InitializePaymentServicesEvent>(_onInitializePaymentServices);
    on<LoadUserSubscriptionDataEvent>(_onLoadUserSubscriptionData);
    on<SyncSubscriptionsEvent>(_onSyncSubscriptions);
    on<ResetSubscriptionStateEvent>(_onResetSubscriptionState);
    on<RestorePurchasesEvent>(_onRestorePurchases);
    on<SubscribeEvent>(_onSubscribe);
    on<CancelSubscriptionEvent>(_onCancelSubscription);
    on<HandleAppleSubscriptionCancellationEvent>(
      _onHandleAppleSubscriptionCancellation,
    );
    on<HandleGoogleSubscriptionCancellationEvent>(
      _onHandleGoogleSubscriptionCancellation,
    );
    on<AddPaymentMethodEvent>(_onAddPaymentMethod);
    on<AddPaymentMethodWithUIEvent>(_onAddPaymentMethodWithUI);
    on<RemovePaymentMethodEvent>(_onRemovePaymentMethod);
    on<SetDefaultPaymentMethodEvent>(_onSetDefaultPaymentMethod);
    on<GetSubscriptionDetailsEvent>(_onGetSubscriptionDetails);

    try {
      _callbackOwner = iapService ?? _subscriptionRepository.iapService;
    } catch (e) {
      AppLogger.logError('SubscriptionBloc.constructor.iapService', e);
    }
    _subscriptionCallback = () {
      if (!isClosed) add(const SyncSubscriptionsEvent(silent: true));
    };
    _callbackOwner?.setOnSubscriptionsUpdatedCallback(_subscriptionCallback);
  }

  @override
  Future<void> close() {
    _callbackOwner?.removeSubscriptionsUpdatedCallback(_subscriptionCallback);
    return super.close();
  }

  /// Remembers whose data is shown. Everything requested for another account is
  /// outdated from here on.
  void _setUser(String? userId) {
    if (userId == _lastKnownUserId) return;
    _lastKnownUserId = userId;
    _accountChanges++;
    _readSequence++;
  }

  /// Runs something the user asked for. Until it ends, refreshes in the
  /// background must not touch the state: screens take the next loaded state as
  /// the result of the action.
  Future<void> _runAction(Future<void> Function() action) async {
    _readSequence++;
    _runningActions++;
    try {
      await action();
    } finally {
      _runningActions--;
      final userId = _lastKnownUserId;
      if (_refreshAfterAction && _runningActions == 0) {
        _refreshAfterAction = false;
        if (userId != null && !isClosed) {
          add(LoadUserSubscriptionDataEvent(userId: userId, silent: true));
        }
      }
    }
  }

  /// Whether a background refresh has to wait for a running action.
  bool _postponeRefresh() {
    if (_runningActions == 0) return false;
    _refreshAfterAction = true;
    return true;
  }

  /// Shows [error] and returns to [previous], so that a failed action does not
  /// take the user's subscriptions off the screen.
  void _emitFailure(
    Emitter<SubscriptionState> emit,
    Object error,
    SubscriptionLoaded? previous,
  ) {
    final wasCanceled = error is PurchaseNotCompleted && error.isCanceled;
    if (!wasCanceled || previous == null) {
      emit(
        SubscriptionError(
          message: describeError(error),
          retryCardAttachment:
              error is ApiException &&
              error.code == SubscriptionRepository.retryCardAttachmentCode,
        ),
      );
    }
    if (previous != null) emit(previous);
  }

  SubscriptionLoaded? _resolvePreviousLoadedState(
    SubscriptionState currentState,
  ) {
    if (currentState is SubscriptionLoaded) {
      return currentState;
    }
    if (currentState is SubscriptionSyncing) {
      return currentState.previousState;
    }
    if (currentState is SubscriptionPaymentLoading) {
      return currentState.previousState;
    }
    if (currentState is SubscriptionSubscribing) {
      return currentState.previousState;
    }
    if (currentState is SubscriptionCancelling) {
      return currentState.previousState;
    }
    return null;
  }

  Future<void> _onInitializePaymentServices(
    InitializePaymentServicesEvent event,
    Emitter<SubscriptionState> emit,
  ) async {
    if (state is SubscriptionLoaded &&
        (state as SubscriptionLoaded).isInitialized) {
      return;
    }

    final read = ++_readSequence;
    emit(const SubscriptionLoading());
    try {
      await _subscriptionRepository.initializePaymentServices();
      if (read != _readSequence) return;

      emit(
        SubscriptionLoaded(
          isInitialized: true,
          isIAPAvailable: _subscriptionRepository.isIAPAvailable,
          isStripeAvailable: _subscriptionRepository.isStripeAvailable,
          iapProducts: _subscriptionRepository.iapProducts,
        ),
      );
    } catch (e) {
      AppLogger.logError('SubscriptionBloc._onInitializePaymentServices', e);
      if (read == _readSequence) {
        emit(SubscriptionError(message: describeError(e)));
      }
    }
  }

  Future<void> _onLoadUserSubscriptionData(
    LoadUserSubscriptionDataEvent event,
    Emitter<SubscriptionState> emit,
  ) async {
    if (event.silent && _postponeRefresh()) return;

    // Another account's data must not be shown, not even while loading.
    final previousLoadedState = _lastKnownUserId == event.userId
        ? _resolvePreviousLoadedState(state)
        : null;
    _setUser(event.userId);
    final read = ++_readSequence;
    _activeLoad = read;
    emit(
      event.silent && previousLoadedState != null
          ? SubscriptionSyncing(previousState: previousLoadedState)
          : const SubscriptionLoading(),
    );
    try {
      if (previousLoadedState == null || !previousLoadedState.isInitialized) {
        await _subscriptionRepository.initializePaymentServices();
      }

      if (read != _readSequence || emit.isDone) return;

      void show(UserSubscriptionData data) {
        if (read != _readSequence || emit.isDone) return;
        if (event.silent && _postponeRefresh()) return;
        bool available(SubscriptionResource resource) =>
            !data.pending.contains(resource) &&
            !data.errors.containsKey(resource);
        emit(
          SubscriptionLoaded(
            subscriptions: available(SubscriptionResource.subscriptions)
                ? data.subscriptions
                : previousLoadedState?.subscriptions ?? const [],
            paymentMethods: available(SubscriptionResource.paymentMethods)
                ? data.paymentMethods
                : previousLoadedState?.paymentMethods ?? const [],
            plans: available(SubscriptionResource.plans)
                ? data.plans
                : previousLoadedState?.plans ?? const [],
            lastSyncResult: data.syncResult,
            pending: data.pending,
            errors: data.errors,
            isInitialized: true,
            isIAPAvailable: _subscriptionRepository.isIAPAvailable,
            isStripeAvailable: _subscriptionRepository.isStripeAvailable,
            iapProducts: _subscriptionRepository.iapProducts,
          ),
        );
      }

      final data = await _subscriptionRepository.loadUserSubscriptionData(
        shouldSync: event.shouldSync,
        onProgress: show,
      );
      show(data);
    } catch (e) {
      AppLogger.logError('SubscriptionBloc._onLoadUserSubscriptionData', e);
      if (read != _readSequence) return;
      if (event.silent && _postponeRefresh()) return;
      if (event.silent) {
        emit(previousLoadedState ?? const SubscriptionInitial());
      } else {
        emit(SubscriptionError(message: describeError(e)));
      }
    } finally {
      if (_activeLoad == read) {
        _activeLoad = null;
        if (read != _readSequence &&
            _lastKnownUserId == event.userId &&
            !isClosed &&
            !_postponeRefresh()) {
          add(
            LoadUserSubscriptionDataEvent(userId: event.userId, silent: true),
          );
        }
      }
    }
  }

  Future<void> _onSyncSubscriptions(
    SyncSubscriptionsEvent event,
    Emitter<SubscriptionState> emit,
  ) async {
    if (_postponeRefresh()) return;
    if (_resolvePreviousLoadedState(state)?.pending.isNotEmpty == true) return;

    final userId = _lastKnownUserId;
    final read = ++_readSequence;
    final previousLoadedState = _resolvePreviousLoadedState(state);
    if (previousLoadedState == null) {
      // The store can report purchases while nobody is signed in. They stay in
      // the store and are synced after sign-in.
      if (userId != null && userId.isNotEmpty) {
        add(
          LoadUserSubscriptionDataEvent(userId: userId, silent: event.silent),
        );
      }
      return;
    }

    emit(SubscriptionSyncing(previousState: previousLoadedState));
    try {
      final subscriptions = await _subscriptionRepository.syncSubscriptions();
      if (read != _readSequence || _postponeRefresh()) return;
      emit(
        previousLoadedState.copyWith(
          subscriptions: subscriptions,
          lastSyncResult: subscriptions,
          errors: {...previousLoadedState.errors}
            ..remove(SubscriptionResource.subscriptions),
        ),
      );
    } catch (e) {
      AppLogger.logError('SubscriptionBloc._onSyncSubscriptions', e);
      if (read != _readSequence || _postponeRefresh()) return;
      if (event.silent) {
        emit(previousLoadedState);
      } else {
        _emitFailure(emit, e, previousLoadedState);
      }
    }
  }

  Future<void> _onResetSubscriptionState(
    ResetSubscriptionStateEvent event,
    Emitter<SubscriptionState> emit,
  ) async {
    try {
      _subscriptionRepository.iapService.reset();
    } catch (e) {
      AppLogger.logError('SubscriptionBloc._onResetSubscriptionState', e);
    }

    _setUser(null);
    _accountChanges++; // Also when nothing had been loaded yet.
    _readSequence++;
    _activeLoad = null;
    _refreshAfterAction = false;
    emit(const SubscriptionInitial());
  }

  Future<void> _onRestorePurchases(
    RestorePurchasesEvent event,
    Emitter<SubscriptionState> emit,
  ) => _runAction(() async {
    _setUser(event.userId);
    final accountChanges = _accountChanges;
    final previousState = _resolvePreviousLoadedState(state);
    if (previousState != null) {
      emit(SubscriptionSyncing(previousState: previousState));
    }
    try {
      await _subscriptionRepository.restorePurchases(event.userId);
      if (accountChanges != _accountChanges) return;
      _refreshAfterAction = false; // Included in the next line.
      add(
        LoadUserSubscriptionDataEvent(userId: event.userId, shouldSync: false),
      );
    } catch (e) {
      AppLogger.logError('SubscriptionBloc._onRestorePurchases', e);
      if (accountChanges != _accountChanges) return;
      var refreshedState = previousState;
      if (previousState != null && e is PurchaseNotCompleted) {
        try {
          final subscriptions = await _subscriptionRepository
              .getUserSubscriptions();
          refreshedState = previousState.copyWith(subscriptions: subscriptions);
        } catch (refreshError) {
          AppLogger.logError('SubscriptionBloc.restoreRefresh', refreshError);
        }
      }
      if (accountChanges != _accountChanges) return;
      _emitFailure(emit, e, refreshedState);
    }
  });

  Future<void> _onSubscribe(
    SubscribeEvent event,
    Emitter<SubscriptionState> emit,
  ) => _runAction(() async {
    _setUser(event.userId);
    final accountChanges = _accountChanges;
    final previousState = _resolvePreviousLoadedState(state);
    emit(SubscriptionSubscribing(previousState: previousState));
    try {
      final acceptedPlan = previousState?.plans
          .where((plan) => plan.id == event.planId)
          .firstOrNull;
      await _subscriptionRepository.createSubscription(
        userId: event.userId,
        planId: event.planId,
        paymentMethodId: event.paymentMethodId,
        paymentMethodType: event.paymentMethodType,
        offerRevision: acceptedPlan?.offerRevision,
        displayedOffer: acceptedPlan?.iapProductDetails,
      );
      if (accountChanges != _accountChanges) return;

      _refreshAfterAction = false; // Included in the next line.
      add(
        LoadUserSubscriptionDataEvent(
          userId: event.userId,
          shouldSync: event.paymentMethodType != PaymentMethodType.iap,
        ),
      );
    } catch (e) {
      AppLogger.logError('SubscriptionBloc._onSubscribe', e);
      if (accountChanges != _accountChanges) return;
      _emitFailure(emit, e, previousState);
      if (e is ApiException && e.code == 'OFFER_CHANGED') {
        add(
          LoadUserSubscriptionDataEvent(
            userId: event.userId,
            silent: true,
            shouldSync: false,
          ),
        );
      }
    }
  });

  Future<void> _onCancelSubscription(
    CancelSubscriptionEvent event,
    Emitter<SubscriptionState> emit,
  ) => _runAction(() async {
    final accountChanges = _accountChanges;
    final previousState = _resolvePreviousLoadedState(state);
    emit(SubscriptionCancelling(previousState: previousState));
    try {
      final updatedSubscription = await _subscriptionRepository
          .cancelSubscription(event.subscriptionId);
      if (accountChanges != _accountChanges || previousState == null) return;

      emit(
        previousState.copyWith(
          subscriptions: [
            for (final subscription in previousState.subscriptions)
              subscription.id == event.subscriptionId
                  ? updatedSubscription
                  : subscription,
          ],
        ),
      );
    } catch (e) {
      AppLogger.logError('SubscriptionBloc._onCancelSubscription', e);
      if (accountChanges != _accountChanges) return;
      _emitFailure(emit, e, previousState);
    }
  });

  Future<void> _onHandleAppleSubscriptionCancellation(
    HandleAppleSubscriptionCancellationEvent event,
    Emitter<SubscriptionState> emit,
  ) => _cancelInStore(
    emit,
    event.subscriptionId,
    provider: 'APPLE',
    storeName: 'App Store',
    page: Uri.https('apps.apple.com', '/account/subscriptions'),
  );

  Future<void> _onHandleGoogleSubscriptionCancellation(
    HandleGoogleSubscriptionCancellationEvent event,
    Emitter<SubscriptionState> emit,
  ) => _cancelInStore(
    emit,
    event.subscriptionId,
    provider: 'GOOGLE',
    storeName: 'Google Play',
    page: Uri.https('play.google.com', '/store/account/subscriptions'),
  );

  /// Only the store can cancel what it bills, so this opens its page.
  Future<void> _cancelInStore(
    Emitter<SubscriptionState> emit,
    String subscriptionId, {
    required String provider,
    required String storeName,
    required Uri page,
  }) async {
    final accountChanges = _accountChanges;
    try {
      final subscription = await _subscriptionRepository.getSubscriptionDetails(
        subscriptionId,
      );
      if (accountChanges != _accountChanges) return;

      if (subscription.provider != provider) {
        add(CancelSubscriptionEvent(subscriptionId: subscriptionId));
      } else if (!await _urlLauncher.launch(page)) {
        throw Exception('Could not launch $storeName subscription page');
      }
    } catch (e) {
      AppLogger.logError('SubscriptionBloc._cancelInStore', e);
      if (accountChanges != _accountChanges) return;
      _emitFailure(emit, e, _resolvePreviousLoadedState(state));
    }
  }

  Future<void> _onAddPaymentMethod(
    AddPaymentMethodEvent event,
    Emitter<SubscriptionState> emit,
  ) => _changePaymentMethods(emit, () async {
    final added = await _subscriptionRepository.addPaymentMethod(
      userId: event.userId,
      paymentMethodId: event.paymentMethodId,
      isDefault: event.isDefault,
    );
    return (current) => _withAdded(current, added, isDefault: event.isDefault);
  });

  Future<void> _onAddPaymentMethodWithUI(
    AddPaymentMethodWithUIEvent event,
    Emitter<SubscriptionState> emit,
  ) => _changePaymentMethods(emit, () async {
    final added = await _subscriptionRepository.addPaymentMethodWithUI(
      userId: event.userId,
      isDefault: event.isDefault,
      reuseConfirmedCard: event.reuseConfirmedCard,
    );
    return (current) => _withAdded(current, added, isDefault: event.isDefault);
  });

  Future<void> _onRemovePaymentMethod(
    RemovePaymentMethodEvent event,
    Emitter<SubscriptionState> emit,
  ) => _changePaymentMethods(emit, () async {
    await _subscriptionRepository.removePaymentMethod(event.paymentMethodId);
    return (List<PaymentMethod> current) => [
      for (final method in current)
        if (method.id != event.paymentMethodId) method,
    ];
  });

  Future<void> _onSetDefaultPaymentMethod(
    SetDefaultPaymentMethodEvent event,
    Emitter<SubscriptionState> emit,
  ) => _changePaymentMethods(emit, () async {
    await _subscriptionRepository.setDefaultPaymentMethod(
      event.paymentMethodId,
    );
    return (List<PaymentMethod> current) {
      if (!current.any((method) => method.id == event.paymentMethodId)) {
        throw Exception('Payment method not found');
      }
      return [
        for (final method in current)
          method.copyWith(isDefault: method.id == event.paymentMethodId),
      ];
    };
  });

  static List<PaymentMethod> _withAdded(
    List<PaymentMethod> current,
    PaymentMethod added, {
    required bool isDefault,
  }) => [
    for (final method in current)
      isDefault ? method.copyWith(isDefault: false) : method,
    added,
  ];

  /// Sends a change of the saved cards with [request], then applies the change
  /// it returns to the cards on screen.
  Future<void> _changePaymentMethods(
    Emitter<SubscriptionState> emit,
    Future<List<PaymentMethod> Function(List<PaymentMethod> current)> Function()
    request,
  ) => _runAction(() async {
    final accountChanges = _accountChanges;
    final previousState = _resolvePreviousLoadedState(state);
    emit(
      previousState == null
          ? const SubscriptionLoading()
          : SubscriptionPaymentLoading(previousState: previousState),
    );

    try {
      final change = await request();
      if (accountChanges != _accountChanges) return;
      final base =
          _resolvePreviousLoadedState(state) ??
          previousState ??
          const SubscriptionLoaded();
      emit(base.copyWith(paymentMethods: change(base.paymentMethods)));
    } catch (e) {
      AppLogger.logError('SubscriptionBloc._changePaymentMethods', e);
      if (accountChanges != _accountChanges) return;
      _emitFailure(emit, e, previousState);
    }
  });

  Future<void> _onGetSubscriptionDetails(
    GetSubscriptionDetailsEvent event,
    Emitter<SubscriptionState> emit,
  ) async {
    try {
      await _subscriptionRepository.getSubscriptionDetails(
        event.subscriptionId,
      );
    } catch (e) {
      AppLogger.logError('SubscriptionBloc._onGetSubscriptionDetails', e);
      _emitFailure(emit, e, _resolvePreviousLoadedState(state));
    }
  }

  ProductDetails? getIAPProductDetailsForPlan(SubscriptionPlan? plan) {
    final String? productId = plan?.iapProductId;
    if (productId == null || productId.isEmpty) return null;

    try {
      return _subscriptionRepository.iapProducts.firstWhere(
        (product) => product.id == productId,
      );
    } catch (e) {
      return null;
    }
  }
}

class UrlLauncherAdapter {
  const UrlLauncherAdapter();

  /// Opens the store app when it handles the link, otherwise the browser.
  Future<bool> launch(Uri uri) =>
      launchUrl(uri, mode: LaunchMode.externalApplication);
}
