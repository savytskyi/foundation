import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/blocs/store/store_state.dart';
import 'package:flutter_app/models/product_model.dart';
import 'package:flutter_app/widgets/store/state_widgets/store_error_widget.dart';
import 'package:flutter_app/widgets/store/state_widgets/store_loaded_widget.dart';
import 'package:flutter_app/widgets/store/state_widgets/store_purchasing_widget.dart';

Product _product({
  required String id,
  required String name,
  String description = 'Useful store item',
  int priceCents = 999,
  Map<String, dynamic>? metadata,
}) {
  return Product(
    id: id,
    name: name,
    description: description,
    priceCents: priceCents,
    currency: 'USD',
    isConsumable: true,
    stripeCheckoutAvailable: true,
    value: 100,
    metadata: metadata,
  );
}

Widget _wrap(Widget child) {
  return MaterialApp(home: child);
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('StoreLoadedWidget', () {
    testWidgets('renders empty state without premium badge', (tester) async {
      await tester.pumpWidget(
        _wrap(
          const StoreLoadedWidget(
            state: StoreLoaded(
              products: [],
              userCredits: 12,
              hasPremiumPack: false,
            ),
          ),
        ),
      );

      expect(find.text('12 available'), findsOneWidget);
      expect(find.text('No products available'), findsOneWidget);
      expect(find.text('Premium Pack Active'), findsNothing);
    });

    testWidgets('renders product types and purchase callback', (tester) async {
      String? purchasedProductId;

      await tester.pumpWidget(
        _wrap(
          StoreLoadedWidget(
            state: StoreLoaded(
              products: [
                _product(
                  id: 'credits',
                  name: 'Credit Bundle',
                  metadata: {'type': 'credits'},
                ),
                _product(
                  id: 'premium',
                  name: 'Premium Pack',
                  priceCents: 1999,
                  metadata: {'type': 'premium_pack'},
                ),
                _product(
                  id: 'boost',
                  name: 'Boost',
                  metadata: {'type': 'boost'},
                ),
                _product(id: 'mystery', name: 'Mystery Item'),
              ],
              userCredits: 42,
              hasPremiumPack: true,
            ),
            onPurchase: (productId) {
              purchasedProductId = productId;
            },
          ),
        ),
      );

      expect(find.text('42 available'), findsOneWidget);
      expect(find.text('Premium Pack Active'), findsOneWidget);
      expect(find.text('Credit Bundle'), findsOneWidget);
      expect(find.text('Premium Pack'), findsOneWidget);
      expect(find.text('Boost'), findsOneWidget);
      expect(find.text('Mystery Item'), findsOneWidget);
      expect(find.text('\$19.99'), findsOneWidget);
      expect(
        find.byIcon(Icons.account_balance_wallet_outlined),
        findsOneWidget,
      );
      expect(find.byIcon(Icons.check_circle_outline), findsOneWidget);
      expect(find.byIcon(Icons.monetization_on), findsOneWidget);
      expect(find.byIcon(Icons.star), findsOneWidget);
      expect(find.byIcon(Icons.rocket_launch), findsOneWidget);
      expect(find.byIcon(Icons.shopping_bag), findsOneWidget);

      await tester.tap(find.widgetWithText(ElevatedButton, 'Purchase').first);
      await tester.pump();

      expect(purchasedProductId, 'credits');
    });

    testWidgets('refresh indicator invokes refresh callback', (tester) async {
      var refreshCount = 0;

      await tester.pumpWidget(
        _wrap(
          StoreLoadedWidget(
            state: StoreLoaded(
              products: [_product(id: 'credits', name: 'Credit Bundle')],
              userCredits: 1,
              hasPremiumPack: false,
            ),
            onRefresh: () {
              refreshCount += 1;
            },
          ),
        ),
      );

      final refreshIndicator = tester.widget<RefreshIndicator>(
        find.byType(RefreshIndicator),
      );
      await refreshIndicator.onRefresh();

      expect(refreshCount, 1);
    });

    testWidgets('back button pops the store route', (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Builder(
            builder: (context) {
              return Scaffold(
                body: ElevatedButton(
                  onPressed: () {
                    Navigator.of(context).push(
                      MaterialPageRoute<void>(
                        builder: (_) => const StoreLoadedWidget(
                          state: StoreLoaded(
                            products: [],
                            userCredits: 0,
                            hasPremiumPack: false,
                          ),
                        ),
                      ),
                    );
                  },
                  child: const Text('Open Store'),
                ),
              );
            },
          ),
        ),
      );

      await tester.tap(find.text('Open Store'));
      await tester.pumpAndSettle();

      expect(find.text('Store'), findsOneWidget);

      await tester.tap(find.byIcon(Icons.arrow_back));
      await tester.pumpAndSettle();

      expect(find.text('Open Store'), findsOneWidget);
      expect(find.text('Store'), findsNothing);
    });
  });

  testWidgets(
    'StorePurchasingWidget keeps store visible under progress overlay',
    (tester) async {
      await tester.pumpWidget(
        _wrap(
          StorePurchasingWidget(
            state: StorePurchasing(
              products: [_product(id: 'credits', name: 'Credit Bundle')],
              userCredits: 5,
              hasPremiumPack: false,
              productId: 'credits',
            ),
          ),
        ),
      );

      expect(find.text('Credit Bundle'), findsOneWidget);
      expect(find.byType(CircularProgressIndicator), findsOneWidget);
    },
  );

  testWidgets('StoreErrorWidget retries only when callback is supplied', (
    tester,
  ) async {
    var retried = false;

    await tester.pumpWidget(
      _wrap(
        StoreErrorWidget(
          message: 'Network unavailable',
          onRetry: () {
            retried = true;
          },
        ),
      ),
    );

    expect(find.text('Network unavailable'), findsOneWidget);

    await tester.tap(find.text('Try Again'));
    await tester.pump();

    expect(retried, isTrue);

    await tester.pumpWidget(
      _wrap(const StoreErrorWidget(message: 'Still unavailable')),
    );

    expect(find.text('Try Again'), findsNothing);
  });
}
