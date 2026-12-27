import 'package:equatable/equatable.dart';
import 'package:flutter_app/models/faq_model.dart';

abstract class FAQState extends Equatable {
  const FAQState();

  @override
  List<Object?> get props => [];
}

class FAQInitial extends FAQState {}

class FAQLoading extends FAQState {}

class FAQLoaded extends FAQState {
  static const Object _unset = Object();
  final List<FAQ> allFaqs;
  final List<FAQ> filteredFaqs;
  final String searchQuery;
  final String? selectedCategory;

  const FAQLoaded({
    required this.allFaqs,
    required this.filteredFaqs,
    this.searchQuery = '',
    this.selectedCategory,
  });

  @override
  List<Object?> get props => [
    allFaqs,
    filteredFaqs,
    searchQuery,
    selectedCategory,
  ];

  FAQLoaded copyWith({
    List<FAQ>? allFaqs,
    List<FAQ>? filteredFaqs,
    String? searchQuery,
    Object? selectedCategory = _unset,
  }) {
    return FAQLoaded(
      allFaqs: allFaqs ?? this.allFaqs,
      filteredFaqs: filteredFaqs ?? this.filteredFaqs,
      searchQuery: searchQuery ?? this.searchQuery,
      selectedCategory: identical(selectedCategory, _unset)
          ? this.selectedCategory
          : selectedCategory as String?,
    );
  }
}

class FAQError extends FAQState {
  final String message;

  const FAQError(this.message);

  @override
  List<Object?> get props => [message];
}
