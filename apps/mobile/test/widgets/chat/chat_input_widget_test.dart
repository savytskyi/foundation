import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/models/message_model.dart';
import 'package:flutter_app/widgets/chat/chat_input_widget.dart';
import 'package:flutter_app/widgets/chat/message_bubble_widget.dart';
import 'package:intl/intl.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('attachment button is disabled when no handler provided', (
    tester,
  ) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: Scaffold(body: ChatInput(onSendMessage: _noopSend)),
      ),
    );

    final buttonFinder = find.byWidgetPredicate(
      (widget) =>
          widget is IconButton &&
          widget.icon is Icon &&
          (widget.icon as Icon).icon == Icons.attach_file,
    );

    final button = tester.widget<IconButton>(buttonFinder);
    expect(button.onPressed, isNull);
  });

  testWidgets('attachment button triggers handler when provided', (
    tester,
  ) async {
    var tapped = false;

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: ChatInput(
            onSendMessage: _noopSend,
            onAttach: () => tapped = true,
          ),
        ),
      ),
    );

    final buttonFinder = find.byWidgetPredicate(
      (widget) =>
          widget is IconButton &&
          widget.icon is Icon &&
          (widget.icon as Icon).icon == Icons.attach_file,
    );

    await tester.tap(buttonFinder);
    expect(tapped, isTrue);
  });

  testWidgets('a message that was not sent stays in the field', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(body: ChatInput(onSendMessage: (_) async => false)),
      ),
    );

    await tester.enterText(find.byType(TextField), 'Long message');
    await tester.pump();
    await tester.tap(find.byTooltip('Send message'));
    await tester.pump();

    expect(find.text('Long message'), findsOneWidget);
  });

  testWidgets('uses dark input fill color in dark theme', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: ThemeData.dark(),
        home: const Scaffold(body: ChatInput(onSendMessage: _noopSend)),
      ),
    );

    final textField = tester.widget<TextField>(find.byType(TextField));

    expect(textField.decoration?.fillColor, Colors.grey.shade800);
  });

  testWidgets('shows the time of the device, not UTC', (tester) async {
    final timestamp = DateTime.utc(2024, 1, 1, 12);
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: MessageBubble(
            isCurrentUser: true,
            message: Message(
              id: '1',
              senderId: 'u',
              content: 'x',
              timestamp: timestamp,
            ),
          ),
        ),
      ),
    );

    expect(
      find.text(DateFormat('h:mm a').format(timestamp.toLocal())),
      findsOneWidget,
    );
  });

  testWidgets('incoming message bubble uses dark surface color', (
    tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: ThemeData.dark(),
        home: Scaffold(
          body: MessageBubble(
            message: Message(
              id: 'msg-1',
              senderId: 'user-2',
              content: 'Hello',
              timestamp: DateTime.utc(2024, 1, 1, 12),
            ),
            isCurrentUser: false,
          ),
        ),
      ),
    );

    final colors = tester
        .widgetList<Container>(find.byType(Container))
        .map((container) => container.decoration)
        .whereType<BoxDecoration>()
        .map((decoration) => decoration.color)
        .toList();

    expect(colors, contains(Colors.grey.shade800));
  });
}

Future<bool> _noopSend(String _) async => true;
