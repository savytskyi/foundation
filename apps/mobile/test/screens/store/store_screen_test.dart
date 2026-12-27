import 'package:bloc_test/bloc_test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/store/store_bloc.dart';
import 'package:flutter_app/blocs/store/store_event.dart';
import 'package:flutter_app/blocs/store/store_state.dart';
import 'package:flutter_app/models/product_model.dart';
import 'package:flutter_app/screens/store/store_screen.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';

class MockStoreBloc extends MockBloc<StoreEvent, StoreState>
    implements StoreBloc {}

class FakeStoreEvent extends Fake implements StoreEvent {}

void main() {
  setUpAll(() {
    registerFallbackValue(FakeStoreEvent());
  });

  Product product({String id = 'credits', String name = 'Credit Bundle'}) {
    return Product(
      id: id,
      name: name,
      description: 'Useful item',
      priceCents: 999,
      currency: 'USD',
      isConsumable: true,
      stripeCheckoutAvailable: true,
      value: 100,
      metadata: const {'type': 'credits'},
    );
  }

  void stubStoreBloc(
    MockStoreBloc storeBloc, {
    required StoreState initialState,
    Stream<StoreState> stream = const Stream<StoreState>.empty(),
  }) {
    when(() => storeBloc.state).thenReturn(initialState);
    whenListen(storeBloc, stream, initialState: initialState);
  }

  Widget buildSubject(StoreBloc storeBloc) {
    return BlocProvider<StoreBloc>.value(
      value: storeBloc,
      child: const MaterialApp(home: StoreScreen(userId: 'user-1')),
    );
  }

  testWidgets('requests store data on mount and shows loading state', (
    tester,
  ) async {
    final storeBloc = MockStoreBloc();
    stubStoreBloc(storeBloc, initialState: StoreLoading());

    await tester.pumpWidget(buildSubject(storeBloc));

    verify(() => storeBloc.add(const StoreLoadRequested('user-1'))).called(1);
    expect(find.text('Loading store...'), findsOneWidget);
  });

  testWidgets(
    'renders loaded state and dispatches refresh and purchase events',
    (tester) async {
      final storeBloc = MockStoreBloc();
      stubStoreBloc(
        storeBloc,
        initialState: StoreLoaded(
          products: [product()],
          userCredits: 9,
          hasPremiumPack: false,
        ),
      );

      await tester.pumpWidget(buildSubject(storeBloc));

      expect(find.text('Credit Bundle'), findsOneWidget);
      expect(find.text('9 available'), findsOneWidget);

      final refreshIndicator = tester.widget<RefreshIndicator>(
        find.byType(RefreshIndicator),
      );
      await refreshIndicator.onRefresh();
      verify(
        () => storeBloc.add(const StoreRefreshRequested('user-1')),
      ).called(1);

      await tester.tap(find.widgetWithText(ElevatedButton, 'Purchase'));
      await tester.pump();
      verify(
        () => storeBloc.add(
          const StorePurchaseRequested(productId: 'credits', userId: 'user-1'),
        ),
      ).called(1);
    },
  );

  testWidgets('renders purchasing overlay and error retry state', (
    tester,
  ) async {
    final storeBloc = MockStoreBloc();
    stubStoreBloc(
      storeBloc,
      initialState: StorePurchasing(
        products: [product()],
        userCredits: 5,
        hasPremiumPack: true,
        productId: 'credits',
      ),
      stream: Stream<StoreState>.fromIterable([
        const StoreError('Store unavailable'),
      ]),
    );

    await tester.pumpWidget(buildSubject(storeBloc));

    expect(find.text('Credit Bundle'), findsOneWidget);
    expect(find.byType(CircularProgressIndicator), findsOneWidget);

    await tester.pump();
    expect(find.text('Store unavailable'), findsOneWidget);

    await tester.tap(find.text('Try Again'));
    await tester.pump();
    verify(() => storeBloc.add(const StoreLoadRequested('user-1'))).called(2);
  });

  testWidgets('renders empty widget for initial state', (tester) async {
    final storeBloc = MockStoreBloc();
    stubStoreBloc(storeBloc, initialState: StoreInitial());

    await tester.pumpWidget(buildSubject(storeBloc));

    expect(find.byType(SizedBox), findsOneWidget);
    verify(() => storeBloc.add(const StoreLoadRequested('user-1'))).called(1);
  });
}
