import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/blocs/subscription/subscription_state.dart';
import 'package:flutter_app/widgets/subscription/state_widgets/subscription_cancelling_widget.dart';
import 'package:flutter_app/widgets/subscription/state_widgets/subscription_payment_loading_widget.dart';
import 'package:flutter_app/widgets/subscription/state_widgets/subscription_subscribing_widget.dart';
import 'package:flutter_app/widgets/subscription/state_widgets/subscription_syncing_widget.dart';

Widget _wrap(Widget child) {
  return MaterialApp(home: Scaffold(body: child));
}

const _loadedState = SubscriptionLoaded(isInitialized: true);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  testWidgets(
    'SubscriptionSyncingWidget shows previous state and sync banner',
    (tester) async {
      await tester.pumpWidget(
        _wrap(
          const SubscriptionSyncingWidget(
            state: SubscriptionSyncing(previousState: _loadedState),
          ),
        ),
      );

      expect(find.text('No Active Subscription'), findsOneWidget);
      expect(find.text('Syncing subscriptions...'), findsOneWidget);
      expect(find.byType(CircularProgressIndicator), findsOneWidget);
    },
  );

  testWidgets('SubscriptionPaymentLoadingWidget shows payment banner', (
    tester,
  ) async {
    await tester.pumpWidget(
      _wrap(
        const SubscriptionPaymentLoadingWidget(
          state: SubscriptionPaymentLoading(previousState: _loadedState),
        ),
      ),
    );

    expect(find.text('No Active Subscription'), findsOneWidget);
    expect(find.text('Processing payment...'), findsOneWidget);
    expect(find.byType(CircularProgressIndicator), findsOneWidget);
  });

  testWidgets(
    'SubscriptionCancellingWidget supports previous and empty states',
    (tester) async {
      await tester.pumpWidget(
        _wrap(
          const SubscriptionCancellingWidget(
            state: SubscriptionCancelling(previousState: _loadedState),
          ),
        ),
      );

      expect(find.text('No Active Subscription'), findsOneWidget);
      expect(find.text('Cancelling subscription...'), findsOneWidget);

      await tester.pumpWidget(
        _wrap(
          const SubscriptionCancellingWidget(state: SubscriptionCancelling()),
        ),
      );

      expect(find.text('Cancelling subscription...'), findsOneWidget);
      expect(find.byType(CircularProgressIndicator), findsOneWidget);
    },
  );

  testWidgets(
    'SubscriptionSubscribingWidget supports previous and empty states',
    (tester) async {
      await tester.pumpWidget(
        _wrap(
          const SubscriptionSubscribingWidget(
            state: SubscriptionSubscribing(previousState: _loadedState),
          ),
        ),
      );

      expect(find.text('No Active Subscription'), findsOneWidget);
      expect(find.text('Processing subscription...'), findsOneWidget);

      await tester.pumpWidget(
        _wrap(
          const SubscriptionSubscribingWidget(state: SubscriptionSubscribing()),
        ),
      );

      expect(find.text('Processing subscription...'), findsOneWidget);
      expect(find.byType(CircularProgressIndicator), findsOneWidget);
    },
  );
}
