import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_app/blocs/support/support_event.dart';
import 'package:flutter_app/blocs/support/support_state.dart';
import 'package:flutter_app/repositories/settings_repository.dart';
import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_app/utils/app_logger.dart';

class SupportBloc extends Bloc<SupportEvent, SupportState> {
  final SettingsRepository _settingsRepository;

  SupportBloc({required SettingsRepository settingsRepository})
    : _settingsRepository = settingsRepository,
      super(SupportInitial()) {
    on<SubmitSupportRequestEvent>(_onSubmitSupportRequest);
  }

  Future<void> _onSubmitSupportRequest(
    SubmitSupportRequestEvent event,
    Emitter<SupportState> emit,
  ) async {
    emit(SupportSubmitting());

    try {
      await _settingsRepository.submitSupportRequest(
        title: event.title,
        email: event.email,
        description: event.description,
        isBugReport: event.isBugReport,
      );

      final message = event.isBugReport
          ? 'Bug report submitted successfully'
          : 'Support request submitted successfully';

      emit(SupportSubmitted(message));
    } catch (e) {
      AppLogger.logError('SupportBloc.submitSupportRequest', e);
      emit(
        SupportError(
          e is ApiException && !e.isTemporary
              ? describeError(e)
              : 'Failed to submit request. Please try again.',
        ),
      );
    }
  }
}
