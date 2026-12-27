import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/blocs/store/store_bloc.dart';
import 'package:flutter_app/blocs/store/store_event.dart';
import 'package:flutter_app/blocs/store/store_state.dart';
import 'package:flutter_app/models/product_model.dart';
import 'package:bloc_test/bloc_test.dart';
import 'package:flutter_app/repositories/product_repository.dart';
import 'package:flutter_app/services/api_client.dart';

class FakeProductRepository extends ProductRepository {
  FakeProductRepository({
    required this.products,
    required this.userCredits,
    required this.hasPremiumPack,
    this.initializeError,
    this.productsError,
    this.purchaseError,
  }) : super(apiClient: ApiClient(baseUrl: 'http://localhost'));

  List<Product> products;
  int userCredits;
  bool hasPremiumPack;
  final Exception? initializeError;
  final Exception? productsError;
  final Exception? purchaseError;
  int initializeCalls = 0;
  int getProductsCalls = 0;
  Future<int>? nextCreditRead;
  int purchaseCalls = 0;
  String? lastPurchaseUserId;
  Product? lastPurchasedProduct;

  @override
  Future<void> initializeProductServices() async {
    initializeCalls += 1;
    if (initializeError != null) {
      throw initializeError!;
    }
  }

  @override
  Future<List<Product>> getProducts() async {
    getProductsCalls += 1;
    if (productsError != null) {
      throw productsError!;
    }
    return products;
  }

  @override
  Future<int> getUserCredits(String userId) async {
    final read = nextCreditRead;
    nextCreditRead = null;
    if (read != null) return read;
    return userCredits;
  }

  @override
  Future<bool> hasUserPurchasedPremiumPack(String userId) async {
    return hasPremiumPack;
  }

  @override
  Future<void> purchaseProduct({
    required String userId,
    required Product product,
  }) async {
    purchaseCalls += 1;
    lastPurchaseUserId = userId;
    lastPurchasedProduct = product;
    if (purchaseError != null) {
      throw purchaseError!;
    }
  }
}

void main() {
  test('initial state is StoreInitial', () {
    final storeBloc = StoreBloc(
      productRepository: FakeProductRepository(
        products: const [],
        userCredits: 0,
        hasPremiumPack: false,
      ),
    );
    expect(storeBloc.state, isA<StoreInitial>());
    storeBloc.close();
  });

  for (final outcome in ['late balance', 'late failure', 'account switch']) {
    test('a purchase and account change supersede a $outcome', () async {
      final repository = FakeProductRepository(
        products: [
          Product(
            id: 'credits',
            name: 'Credits',
            description: '',
            priceCents: 99,
            currency: 'USD',
            isConsumable: true,
            value: 10,
          ),
        ],
        userCredits: 0,
        hasPremiumPack: false,
      );
      final bloc = StoreBloc(productRepository: repository);
      addTearDown(bloc.close);
      Future<StoreLoaded> loaded(int balance) => bloc.stream
          .where(
            (state) => state is StoreLoaded && state.userCredits == balance,
          )
          .cast<StoreLoaded>()
          .first;

      final initial = loaded(0);
      bloc.add(const StoreLoadRequested('user-1'));
      await initial;
      final stale = Completer<int>();
      repository.nextCreditRead = stale.future;
      bloc.add(const StoreRefreshRequested('user-1'));
      await Future<void>.delayed(Duration.zero);
      expect(repository.nextCreditRead, isNull);

      repository.userCredits = outcome == 'account switch' ? 42 : 10;
      final fresh = loaded(repository.userCredits);
      if (outcome == 'account switch') {
        bloc.add(const StoreLoadRequested('user-2'));
      } else {
        bloc.add(
          const StorePurchaseRequested(userId: 'user-1', productId: 'credits'),
        );
      }
      await fresh;

      if (outcome == 'late failure') {
        stale.completeError(StateError('stale network failure'));
      } else {
        stale.complete(0);
      }
      await Future<void>.delayed(Duration.zero);
      expect(
        bloc.state,
        isA<StoreLoaded>().having(
          (state) => state.userCredits,
          'balance',
          repository.userCredits,
        ),
      );
      expect(repository.purchaseCalls, outcome == 'account switch' ? 0 : 1);
    });
  }

  group('StoreLoadRequested', () {
    final product = Product(
      id: '1',
      name: 'Test Product',
      description: 'A test product',
      priceCents: 999,
      currency: 'USD',
      isConsumable: true,
      value: 100,
    );
    final products = [product];

    blocTest<StoreBloc, StoreState>(
      'emits [StoreLoading, StoreLoaded] when successful',
      build: () => StoreBloc(
        productRepository: FakeProductRepository(
          products: products,
          userCredits: 100,
          hasPremiumPack: false,
        ),
      ),
      act: (bloc) => bloc.add(const StoreLoadRequested('1')),
      expect: () => [
        isA<StoreLoading>(),
        isA<StoreLoaded>()
            .having((s) => s.products.length, 'products.length', 1)
            .having((s) => s.userCredits, 'userCredits', 100)
            .having((s) => s.hasPremiumPack, 'hasPremiumPack', false),
      ],
    );

    blocTest<StoreBloc, StoreState>(
      'emits [StoreLoading, StoreError] when unsuccessful',
      build: () => StoreBloc(
        productRepository: FakeProductRepository(
          products: products,
          userCredits: 0,
          hasPremiumPack: false,
          productsError: Exception('Failed to load'),
        ),
      ),
      act: (bloc) => bloc.add(const StoreLoadRequested('1')),
      expect: () => [
        isA<StoreLoading>(),
        isA<StoreError>().having(
          (e) => e.message,
          'message',
          'Failed to load store data: Failed to load',
        ),
      ],
    );

    blocTest<StoreBloc, StoreState>(
      'emits StoreError when initialization fails before products load',
      build: () => StoreBloc(
        productRepository: FakeProductRepository(
          products: products,
          userCredits: 0,
          hasPremiumPack: false,
          initializeError: Exception('IAP unavailable'),
        ),
      ),
      act: (bloc) => bloc.add(const StoreLoadRequested('user-1')),
      expect: () => [
        isA<StoreLoading>(),
        isA<StoreError>().having(
          (e) => e.message,
          'message',
          contains('IAP unavailable'),
        ),
      ],
    );

    late FakeProductRepository refreshRepository;

    blocTest<StoreBloc, StoreState>(
      'refresh reloads store data without reinitializing services',
      build: () {
        refreshRepository = FakeProductRepository(
          products: products,
          userCredits: 100,
          hasPremiumPack: false,
        );
        return StoreBloc(productRepository: refreshRepository);
      },
      act: (bloc) {
        bloc.add(const StoreLoadRequested('user-1'));
        bloc.add(const StoreRefreshRequested('user-1'));
      },
      expect: () => [isA<StoreLoading>(), isA<StoreLoaded>()],
      verify: (bloc) {
        expect(bloc.state, isA<StoreLoaded>());
        expect(refreshRepository.initializeCalls, 1);
        expect(refreshRepository.getProductsCalls, 2);
      },
    );
  });

  group('StorePurchaseRequested', () {
    final product = Product(
      id: 'credits_100',
      name: 'Credits',
      description: 'A credit pack',
      priceCents: 999,
      currency: 'USD',
      isConsumable: true,
      value: 100,
    );

    late FakeProductRepository successfulPurchaseRepository;

    blocTest<StoreBloc, StoreState>(
      'purchases selected product and reloads store data',
      build: () {
        successfulPurchaseRepository = FakeProductRepository(
          products: [product],
          userCredits: 200,
          hasPremiumPack: true,
        );
        return StoreBloc(productRepository: successfulPurchaseRepository);
      },
      act: (bloc) async {
        final loaded = bloc.stream.firstWhere((state) => state is StoreLoaded);
        bloc.add(const StoreLoadRequested('user-1'));
        await loaded;
        bloc.add(
          const StorePurchaseRequested(
            productId: 'credits_100',
            userId: 'user-1',
          ),
        );
      },
      expect: () => [
        isA<StoreLoading>(),
        isA<StoreLoaded>(),
        isA<StorePurchasing>()
            .having((state) => state.productId, 'productId', 'credits_100')
            .having((state) => state.userCredits, 'userCredits', 200),
        isA<StoreLoaded>()
            .having((state) => state.userCredits, 'userCredits', 200)
            .having((state) => state.hasPremiumPack, 'hasPremiumPack', true),
      ],
      verify: (_) {
        expect(successfulPurchaseRepository.purchaseCalls, 1);
        expect(successfulPurchaseRepository.lastPurchaseUserId, 'user-1');
        expect(successfulPurchaseRepository.lastPurchasedProduct, product);
        expect(successfulPurchaseRepository.getProductsCalls, 2);
      },
    );

    late FakeProductRepository missingProductRepository;

    blocTest<StoreBloc, StoreState>(
      'emits StoreError when selected product is missing',
      build: () {
        missingProductRepository = FakeProductRepository(
          products: [product],
          userCredits: 100,
          hasPremiumPack: false,
        );
        return StoreBloc(productRepository: missingProductRepository);
      },
      act: (bloc) async {
        final loaded = bloc.stream.firstWhere((state) => state is StoreLoaded);
        bloc.add(const StoreLoadRequested('user-1'));
        await loaded;
        bloc.add(
          const StorePurchaseRequested(productId: 'missing', userId: 'user-1'),
        );
      },
      expect: () => [
        isA<StoreLoading>(),
        isA<StoreLoaded>(),
        isA<StorePurchasing>().having(
          (state) => state.productId,
          'productId',
          'missing',
        ),
        isA<StoreError>().having(
          (state) => state.message,
          'message',
          contains('Product not found'),
        ),
        // The products stay on the screen.
        isA<StoreLoaded>(),
      ],
      verify: (_) {
        expect(missingProductRepository.purchaseCalls, 0);
        expect(missingProductRepository.getProductsCalls, 1);
      },
    );

    late FakeProductRepository failedPurchaseRepository;

    blocTest<StoreBloc, StoreState>(
      'emits StoreError when repository purchase fails',
      build: () {
        failedPurchaseRepository = FakeProductRepository(
          products: [product],
          userCredits: 100,
          hasPremiumPack: false,
          purchaseError: Exception('payment declined'),
        );
        return StoreBloc(productRepository: failedPurchaseRepository);
      },
      act: (bloc) async {
        final loaded = bloc.stream.firstWhere((state) => state is StoreLoaded);
        bloc.add(const StoreLoadRequested('user-1'));
        await loaded;
        bloc.add(
          const StorePurchaseRequested(
            productId: 'credits_100',
            userId: 'user-1',
          ),
        );
      },
      expect: () => [
        isA<StoreLoading>(),
        isA<StoreLoaded>(),
        isA<StorePurchasing>(),
        isA<StoreError>().having(
          (state) => state.message,
          'message',
          contains('payment declined'),
        ),
        // The products stay on the screen.
        isA<StoreLoaded>(),
      ],
      verify: (_) {
        expect(failedPurchaseRepository.purchaseCalls, 1);
        expect(failedPurchaseRepository.getProductsCalls, 1);
      },
    );

    late FakeProductRepository ignoredPurchaseRepository;

    blocTest<StoreBloc, StoreState>(
      'ignores purchase requests before products are loaded',
      build: () {
        ignoredPurchaseRepository = FakeProductRepository(
          products: [product],
          userCredits: 100,
          hasPremiumPack: false,
        );
        return StoreBloc(productRepository: ignoredPurchaseRepository);
      },
      act: (bloc) => bloc.add(
        const StorePurchaseRequested(
          productId: 'credits_100',
          userId: 'user-1',
        ),
      ),
      expect: () => <StoreState>[],
      verify: (_) {
        expect(ignoredPurchaseRepository.purchaseCalls, 0);
      },
    );
  });
}
