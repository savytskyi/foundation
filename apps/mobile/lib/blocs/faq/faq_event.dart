import 'package:equatable/equatable.dart';

abstract class FAQEvent extends Equatable {
  const FAQEvent();

  @override
  List<Object?> get props => [];
}

class LoadFAQsEvent extends FAQEvent {}

class SearchFAQsEvent extends FAQEvent {
  final String query;

  const SearchFAQsEvent(this.query);

  @override
  List<Object?> get props => [query];
}

class FilterFAQsByCategoryEvent extends FAQEvent {
  final String? category;

  const FilterFAQsByCategoryEvent(this.category);

  @override
  List<Object?> get props => [category];
}
