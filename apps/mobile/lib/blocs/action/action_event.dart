import 'package:equatable/equatable.dart';

abstract class ActionEvent extends Equatable {
  const ActionEvent();

  // coverage:ignore-start
  @override
  List<Object?> get props => [];
  // coverage:ignore-end
}

class TestPushNotificationEvent extends ActionEvent {
  final String title;
  final String body;
  final String route;

  const TestPushNotificationEvent({
    required this.title,
    required this.body,
    required this.route,
  });

  @override
  List<Object?> get props => [title, body, route];
}
