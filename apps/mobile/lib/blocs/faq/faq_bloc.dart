import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_app/blocs/faq/faq_event.dart';
import 'package:flutter_app/blocs/faq/faq_state.dart';
import 'package:flutter_app/models/faq_model.dart';
import 'package:flutter_app/repositories/settings_repository.dart';
import 'package:flutter_app/utils/app_logger.dart';

class FAQBloc extends Bloc<FAQEvent, FAQState> {
  final SettingsRepository _settingsRepository;

  FAQBloc({required SettingsRepository settingsRepository})
    : _settingsRepository = settingsRepository,
      super(FAQInitial()) {
    on<LoadFAQsEvent>(_onLoadFAQs);
    on<SearchFAQsEvent>(_onSearchFAQs);
    on<FilterFAQsByCategoryEvent>(_onFilterFAQsByCategory);
  }

  Future<void> _onLoadFAQs(LoadFAQsEvent event, Emitter<FAQState> emit) async {
    emit(FAQLoading());

    try {
      final faqs = await _settingsRepository.getFAQs();

      emit(FAQLoaded(allFaqs: faqs, filteredFaqs: faqs));
    } catch (e) {
      AppLogger.logError('FAQBloc.loadFAQs', e);
      emit(const FAQError('Failed to load FAQs'));
    }
  }

  void _onSearchFAQs(SearchFAQsEvent event, Emitter<FAQState> emit) {
    if (state is FAQLoaded) {
      final currentState = state as FAQLoaded;
      final filteredFaqs = _filterFAQs(
        currentState.allFaqs,
        event.query,
        currentState.selectedCategory,
      );

      emit(
        currentState.copyWith(
          searchQuery: event.query,
          filteredFaqs: filteredFaqs,
        ),
      );
    }
  }

  void _onFilterFAQsByCategory(
    FilterFAQsByCategoryEvent event,
    Emitter<FAQState> emit,
  ) {
    if (state is FAQLoaded) {
      final currentState = state as FAQLoaded;
      final filteredFaqs = _filterFAQs(
        currentState.allFaqs,
        currentState.searchQuery,
        event.category,
      );

      emit(
        currentState.copyWith(
          selectedCategory: event.category,
          filteredFaqs: filteredFaqs,
        ),
      );
    }
  }

  List<FAQ> _filterFAQs(List<FAQ> faqs, String searchQuery, String? category) {
    var filtered = faqs;

    // Filter by search query
    if (searchQuery.isNotEmpty) {
      final query = searchQuery.toLowerCase();
      filtered = filtered.where((faq) {
        return faq.question.toLowerCase().contains(query) ||
            faq.answer.toLowerCase().contains(query);
      }).toList();
    }

    // Filter by category
    if (category != null && category.isNotEmpty) {
      filtered = filtered.where((faq) => faq.category == category).toList();
    }

    return filtered;
  }
}
