import 'package:flutter/material.dart';
import 'package:flutter_app/models/faq_model.dart';
import 'package:flutter_app/widgets/faq/faq_item_widget.dart';
import 'package:flutter_app/widgets/faq/state_widgets/faq_empty_widget.dart';

class FAQLoadedWidget extends StatelessWidget {
  final List<FAQ> faqs;
  final List<String> categories;
  final String searchQuery;
  final String? selectedCategory;
  final Function(String) onSearchChanged;
  final Function(String?) onCategoryChanged;

  const FAQLoadedWidget({
    super.key,
    required this.faqs,
    required this.categories,
    required this.searchQuery,
    required this.selectedCategory,
    required this.onSearchChanged,
    required this.onCategoryChanged,
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        // Search bar
        Padding(
          padding: const EdgeInsets.all(16),
          child: TextField(
            decoration: InputDecoration(
              hintText: 'Search FAQs...',
              prefixIcon: const Icon(Icons.search),
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(12),
              ),
              filled: true,
              fillColor: Theme.of(context).colorScheme.surface,
            ),
            onChanged: onSearchChanged,
          ),
        ),

        // Category filter
        if (categories.length > 1)
          SizedBox(
            height: 40,
            child: ListView.builder(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 16),
              itemCount: categories.length,
              itemBuilder: (context, index) {
                final category = categories[index];
                final isSelected = (selectedCategory ?? 'All') == category;

                return Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: FilterChip(
                    label: Text(category),
                    selected: isSelected,
                    onSelected: (selected) {
                      onCategoryChanged(
                        selected && category != 'All' ? category : null,
                      );
                    },
                  ),
                );
              },
            ),
          ),

        const SizedBox(height: 8),

        // FAQ List
        Expanded(
          child: faqs.isEmpty
              ? FAQEmptyWidget(searchQuery: searchQuery)
              : ListView.builder(
                  padding: const EdgeInsets.all(16),
                  itemCount: faqs.length,
                  itemBuilder: (context, index) =>
                      FAQItemWidget(faq: faqs[index]),
                ),
        ),
      ],
    );
  }
}
