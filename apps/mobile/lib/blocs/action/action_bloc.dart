import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_app/blocs/action/action_event.dart';
import 'package:flutter_app/blocs/action/action_state.dart';
import 'package:flutter_app/services/api_client.dart';
import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_app/utils/app_logger.dart';

class ActionBloc extends Bloc<ActionEvent, ActionState> {
  final ApiClient _apiClient;

  ActionBloc({required ApiClient apiClient})
    : _apiClient = apiClient,
      super(ActionInitial()) {
    on<TestPushNotificationEvent>(_onTestPushNotification);
  }

  Future<void> _onTestPushNotification(
    TestPushNotificationEvent event,
    Emitter<ActionState> emit,
  ) async {
    emit(ActionLoading());

    try {
      final response = await _apiClient.post(
        '/api/users/debug-push-delayed',
        data: {'title': event.title, 'body': event.body, 'route': event.route},
      );

      final responseMap = response is Map
          ? Map<String, dynamic>.from(response)
          : <String, dynamic>{};
      final message =
          responseMap['message'] as String? ?? 'Push notification scheduled';
      emit(ActionSuccess(message));
    } catch (e) {
      AppLogger.logError('ActionBloc.testPushNotification', e);
      emit(ActionError(describeError(e)));
    }
  }
}
