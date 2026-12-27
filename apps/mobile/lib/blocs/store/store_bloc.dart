import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_app/blocs/store/store_event.dart';
import 'package:flutter_app/blocs/store/store_state.dart';
import 'package:flutter_app/models/product_model.dart';
import 'package:flutter_app/repositories/product_repository.dart';
import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_app/services/iap/purchase_not_completed.dart';
import 'package:flutter_app/utils/app_logger.dart';

class StoreBloc extends Bloc<StoreEvent, StoreState> {
  final ProductRepository _productRepository;
  bool _isInitialized = false;

  String? _userId;
  int _accountChanges = 0;
  int _readSequence = 0;

  void _setUser(String? userId) {
    if (_userId == userId) return;
    _userId = userId;
    _accountChanges++;
  }

  StoreBloc({required ProductRepository productRepository})
    : _productRepository = productRepository,
      super(StoreInitial()) {
    on<StoreLoadRequested>(_onStoreLoadRequested);
    on<StoreRefreshRequested>(_onStoreRefreshRequested);
    on<StorePurchaseRequested>(_onStorePurchaseRequested);
    on<StoreResetRequested>((event, emit) {
      _setUser(null);
      _readSequence++;
      emit(StoreInitial());
    });
  }

  Future<void> _onStoreLoadRequested(
    StoreLoadRequested event,
    Emitter<StoreState> emit,
  ) async {
    _setUser(event.userId);
    emit(StoreLoading());
    await _loadStoreData(event.userId, emit);
  }

  Future<void> _onStoreRefreshRequested(
    StoreRefreshRequested event,
    Emitter<StoreState> emit,
  ) async {
    if (_userId != event.userId || state is StorePurchasing) return;
    await _loadStoreData(event.userId, emit);
  }

  Future<void> _onStorePurchaseRequested(
    StorePurchaseRequested event,
    Emitter<StoreState> emit,
  ) async {
    if (state is StoreLoaded && _userId == event.userId) {
      final accountChanges = _accountChanges;
      final read = ++_readSequence;
      final currentState = state as StoreLoaded;
      emit(
        StorePurchasing(
          products: currentState.products,
          userCredits: currentState.userCredits,
          hasPremiumPack: currentState.hasPremiumPack,
          productId: event.productId,
        ),
      );

      try {
        final product = currentState.products.firstWhere(
          (item) => item.id == event.productId,
          orElse: () => throw Exception('Product not found'),
        );

        await _productRepository.purchaseProduct(
          userId: event.userId,
          product: product,
        );

        if (accountChanges != _accountChanges) return;
        // Reload store data to reflect purchase
        await _loadStoreData(event.userId, emit);
      } catch (e) {
        AppLogger.logError('StoreBloc.purchase', e);
        if (accountChanges != _accountChanges || read != _readSequence) return;
        final wasCanceled = e is PurchaseNotCompleted && e.isCanceled;
        if (!wasCanceled) emit(StoreError(describeError(e)));
        if (e is ApiException && e.code == 'OFFER_CHANGED') {
          await _loadStoreData(event.userId, emit);
        } else {
          emit(currentState);
        }
      }
    }
  }

  Future<void> _loadStoreData(String userId, Emitter<StoreState> emit) async {
    final read = ++_readSequence;
    try {
      if (!_isInitialized) {
        await _productRepository.initializeProductServices();
        _isInitialized = true;
      }

      late final List<Product> products;
      late final int userCredits;
      late final bool hasPremiumPack;
      await Future.wait([
        _productRepository.getProducts().then((value) => products = value),
        _productRepository
            .getUserCredits(userId)
            .then((value) => userCredits = value),
        _productRepository
            .hasUserPurchasedPremiumPack(userId)
            .then((value) => hasPremiumPack = value),
      ]);
      if (read != _readSequence) return;

      emit(
        StoreLoaded(
          products: products,
          userCredits: userCredits,
          hasPremiumPack: hasPremiumPack,
        ),
      );
    } catch (e) {
      AppLogger.logError('StoreBloc.loadStoreData', e);
      if (read != _readSequence) return;
      emit(StoreError('Failed to load store data: ${describeError(e)}'));
    }
  }
}
