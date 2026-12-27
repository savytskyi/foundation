import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_app/blocs/bloc_providers.dart';
import 'package:flutter_app/blocs/faq/faq_bloc.dart';
import 'package:flutter_app/blocs/faq/faq_event.dart';
import 'package:flutter_app/blocs/faq/faq_state.dart';
import 'package:flutter_app/models/faq_model.dart';
import 'package:flutter_app/widgets/common/custom_app_bar.dart';
import 'package:flutter_app/widgets/faq/state_widgets/faq_loading_widget.dart';
import 'package:flutter_app/widgets/faq/state_widgets/faq_error_widget.dart';
import 'package:flutter_app/widgets/faq/state_widgets/faq_empty_widget.dart';
import 'package:flutter_app/widgets/faq/state_widgets/faq_loaded_widget.dart';

class FAQScreen extends StatelessWidget {
  const FAQScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return BlocProvider(
      create: (context) =>
          FAQBloc(settingsRepository: BlocProviders.settingsRepository)
            ..add(LoadFAQsEvent()),
      child: const _FAQScreenContent(),
    );
  }
}

class _FAQScreenContent extends StatelessWidget {
  const _FAQScreenContent();

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: const CustomAppBar(title: 'FAQs'),
      body: BlocBuilder<FAQBloc, FAQState>(
        builder: (context, state) {
          return _buildStateWidget(context, state);
        },
      ),
    );
  }

  Widget _buildStateWidget(BuildContext context, FAQState state) {
    if (state is FAQLoading) {
      return const FAQLoadingWidget();
    } else if (state is FAQError) {
      return FAQErrorWidget(
        message: state.message,
        onRetry: () => context.read<FAQBloc>().add(LoadFAQsEvent()),
      );
    } else if (state is FAQLoaded) {
      if (state.allFaqs.isEmpty) {
        return const FAQEmptyWidget(searchQuery: '');
      }
      return FAQLoadedWidget(
        faqs: state.filteredFaqs,
        categories: _getCategories(state.allFaqs),
        searchQuery: state.searchQuery,
        selectedCategory: state.selectedCategory,
        onSearchChanged: (query) {
          context.read<FAQBloc>().add(SearchFAQsEvent(query));
        },
        onCategoryChanged: (category) {
          context.read<FAQBloc>().add(FilterFAQsByCategoryEvent(category));
        },
      );
    }
    return const SizedBox.shrink();
  }

  List<String> _getCategories(List<FAQ> faqs) {
    final categories = <String>{};
    for (final faq in faqs) {
      if (faq.category != null) {
        categories.add(faq.category!);
      }
    }
    return ['All', ...categories.toList()..sort()];
  }
}
