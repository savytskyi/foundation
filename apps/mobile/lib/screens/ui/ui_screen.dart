import 'package:flutter/material.dart';

class UIScreen extends StatefulWidget {
  const UIScreen({super.key});

  @override
  State<UIScreen> createState() => _UIScreenState();
}

class _UIScreenState extends State<UIScreen> {
  bool _switchValue = false;
  bool _checkboxValue = false;
  int _radioValue = 1;
  double _sliderValue = 50.0;
  String _dropdownValue = 'Option 1';
  final TextEditingController _textController = TextEditingController();

  @override
  void dispose() {
    _textController.dispose();
    super.dispose();
  }

  void _showDialog() {
    showDialog(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Sample Dialog'),
        content: const Text('This is a sample dialog to test the theme.'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('Cancel'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('OK'),
          ),
        ],
      ),
    );
  }

  void _showBottomSheet() {
    showModalBottomSheet(
      context: context,
      builder: (context) => Container(
        padding: const EdgeInsets.all(24),
        height: 300,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Bottom Sheet',
              style: Theme.of(context).textTheme.headlineSmall,
            ),
            const SizedBox(height: 16),
            const Text('This is a sample bottom sheet to test the theme.'),
            const SizedBox(height: 24),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceEvenly,
              children: [
                TextButton(
                  onPressed: () => Navigator.pop(context),
                  child: const Text('Cancel'),
                ),
                ElevatedButton(
                  onPressed: () => Navigator.pop(context),
                  child: const Text('OK'),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  void _showSnackBar(String message, {bool isError = false}) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(message),
        backgroundColor: isError ? Theme.of(context).colorScheme.error : null,
        action: SnackBarAction(
          label: 'Dismiss',
          onPressed: () => ScaffoldMessenger.of(context).hideCurrentSnackBar(),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final textTheme = theme.textTheme;
    final colorScheme = theme.colorScheme;
    final isMobile = MediaQuery.of(context).size.width < 768;

    return Scaffold(
      appBar: AppBar(
        title: const Text('UI Elements'),
        leading: isMobile
            ? Builder(
                builder: (context) => IconButton(
                  icon: const Icon(Icons.menu),
                  onPressed: () {
                    Scaffold.maybeOf(context)?.openDrawer();
                  },
                ),
              )
            : null,
        automaticallyImplyLeading: false,
        actions: [
          IconButton(
            icon: const Icon(Icons.palette),
            onPressed: () => _showSnackBar('Theme palette icon pressed'),
          ),
        ],
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Typography Section
            _buildSection(
              title: 'Typography',
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Display Large', style: textTheme.displayLarge),
                  const SizedBox(height: 8),
                  Text('Display Medium', style: textTheme.displayMedium),
                  const SizedBox(height: 8),
                  Text('Display Small', style: textTheme.displaySmall),
                  const SizedBox(height: 8),
                  Text('Headline Large', style: textTheme.headlineLarge),
                  const SizedBox(height: 8),
                  Text('Headline Medium', style: textTheme.headlineMedium),
                  const SizedBox(height: 8),
                  Text('Headline Small', style: textTheme.headlineSmall),
                  const SizedBox(height: 8),
                  Text('Title Large', style: textTheme.titleLarge),
                  const SizedBox(height: 8),
                  Text('Title Medium', style: textTheme.titleMedium),
                  const SizedBox(height: 8),
                  Text('Title Small', style: textTheme.titleSmall),
                  const SizedBox(height: 8),
                  Text('Body Large', style: textTheme.bodyLarge),
                  const SizedBox(height: 8),
                  Text('Body Medium', style: textTheme.bodyMedium),
                  const SizedBox(height: 8),
                  Text('Body Small', style: textTheme.bodySmall),
                  const SizedBox(height: 8),
                  Text('Label Large', style: textTheme.labelLarge),
                  const SizedBox(height: 8),
                  Text('Label Medium', style: textTheme.labelMedium),
                  const SizedBox(height: 8),
                  Text('Label Small', style: textTheme.labelSmall),
                ],
              ),
            ),

            // Colors Section
            _buildSection(
              title: 'Colors',
              child: Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  _buildColorCard('Primary', colorScheme.primary),
                  _buildColorCard('Secondary', colorScheme.secondary),
                  _buildColorCard('Tertiary', colorScheme.tertiary),
                  _buildColorCard('Error', colorScheme.error),
                  _buildColorCard('Surface', colorScheme.surface),
                  _buildColorCard('Background', colorScheme.surface),
                  _buildColorCard('Outline', colorScheme.outline),
                ],
              ),
            ),

            // Buttons Section
            _buildSection(
              title: 'Buttons',
              child: Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  ElevatedButton(
                    onPressed: () => _showSnackBar('Elevated Button pressed'),
                    child: const Text('Elevated'),
                  ),
                  FilledButton(
                    onPressed: () => _showSnackBar('Filled Button pressed'),
                    child: const Text('Filled'),
                  ),
                  OutlinedButton(
                    onPressed: () => _showSnackBar('Outlined Button pressed'),
                    child: const Text('Outlined'),
                  ),
                  TextButton(
                    onPressed: () => _showSnackBar('Text Button pressed'),
                    child: const Text('Text'),
                  ),
                  IconButton(
                    onPressed: () => _showSnackBar('Icon Button pressed'),
                    icon: const Icon(Icons.favorite),
                  ),
                  FloatingActionButton(
                    onPressed: () => _showSnackBar('FAB pressed'),
                    child: const Icon(Icons.add),
                  ),
                ],
              ),
            ),

            // Input Fields Section
            _buildSection(
              title: 'Input Fields',
              child: Column(
                children: [
                  TextField(
                    controller: _textController,
                    decoration: const InputDecoration(
                      labelText: 'Standard TextField',
                      hintText: 'Enter text here',
                      prefixIcon: Icon(Icons.text_fields),
                    ),
                  ),
                  const SizedBox(height: 16),
                  const TextField(
                    decoration: InputDecoration(
                      labelText: 'Password Field',
                      hintText: 'Enter password',
                      prefixIcon: Icon(Icons.lock),
                      suffixIcon: Icon(Icons.visibility),
                    ),
                    obscureText: true,
                  ),
                  const SizedBox(height: 16),
                  TextField(
                    decoration: InputDecoration(
                      labelText: 'Error Field',
                      hintText: 'This field has an error',
                      prefixIcon: const Icon(Icons.error),
                      errorText: 'This is an error message',
                      errorBorder: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(12),
                        borderSide: BorderSide(
                          color: colorScheme.error,
                          width: 2,
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),

            // Selection Controls Section
            _buildSection(
              title: 'Selection Controls',
              child: Column(
                children: [
                  SwitchListTile(
                    title: const Text('Switch'),
                    value: _switchValue,
                    onChanged: (value) => setState(() => _switchValue = value),
                  ),
                  CheckboxListTile(
                    title: const Text('Checkbox'),
                    value: _checkboxValue,
                    onChanged: (value) =>
                        setState(() => _checkboxValue = value ?? false),
                  ),
                  RadioGroup<int>(
                    groupValue: _radioValue,
                    onChanged: (value) {
                      if (value != null) {
                        setState(() => _radioValue = value);
                      }
                    },
                    child: const Column(
                      children: [
                        RadioListTile<int>(
                          title: Text('Radio Option 1'),
                          value: 1,
                        ),
                        RadioListTile<int>(
                          title: Text('Radio Option 2'),
                          value: 2,
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 16),
                  Text('Slider: ${_sliderValue.round()}'),
                  Slider(
                    value: _sliderValue,
                    min: 0,
                    max: 100,
                    divisions: 10,
                    label: _sliderValue.round().toString(),
                    onChanged: (value) => setState(() => _sliderValue = value),
                  ),
                ],
              ),
            ),

            // Dropdown Section
            _buildSection(
              title: 'Dropdown',
              child: DropdownButtonFormField<String>(
                initialValue: _dropdownValue,
                decoration: const InputDecoration(
                  labelText: 'Select Option',
                  prefixIcon: Icon(Icons.arrow_drop_down),
                ),
                items: ['Option 1', 'Option 2', 'Option 3']
                    .map(
                      (String value) => DropdownMenuItem<String>(
                        value: value,
                        child: Text(value),
                      ),
                    )
                    .toList(),
                onChanged: (value) => setState(() => _dropdownValue = value!),
              ),
            ),

            // Cards Section
            _buildSection(
              title: 'Cards',
              child: Column(
                children: [
                  Card(
                    child: ListTile(
                      leading: const Icon(Icons.info),
                      title: const Text('Standard Card'),
                      subtitle: const Text(
                        'This is a standard card with content',
                      ),
                      trailing: const Icon(Icons.arrow_forward_ios),
                      onTap: () => _showSnackBar('Card tapped'),
                    ),
                  ),
                  const SizedBox(height: 8),
                  Card(
                    elevation: 8,
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('Elevated Card', style: textTheme.titleMedium),
                          const SizedBox(height: 8),
                          const Text(
                            'This card has higher elevation and custom content.',
                          ),
                          const SizedBox(height: 16),
                          Row(
                            mainAxisAlignment: MainAxisAlignment.end,
                            children: [
                              TextButton(
                                onPressed: () =>
                                    _showSnackBar('Card action pressed'),
                                child: const Text('ACTION'),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),

            // Dialogs & Sheets Section
            _buildSection(
              title: 'Dialogs & Sheets',
              child: Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  ElevatedButton(
                    onPressed: _showDialog,
                    child: const Text('Show Dialog'),
                  ),
                  ElevatedButton(
                    onPressed: _showBottomSheet,
                    child: const Text('Show Bottom Sheet'),
                  ),
                  ElevatedButton(
                    onPressed: () => _showSnackBar('Success message'),
                    child: const Text('Show SnackBar'),
                  ),
                  ElevatedButton(
                    onPressed: () =>
                        _showSnackBar('Error message', isError: true),
                    child: const Text('Show Error'),
                  ),
                ],
              ),
            ),

            // Progress Indicators Section
            _buildSection(
              title: 'Progress Indicators',
              child: Column(
                children: [
                  const Text('Circular Progress'),
                  const SizedBox(height: 8),
                  const CircularProgressIndicator(),
                  const SizedBox(height: 16),
                  const Text('Linear Progress'),
                  const SizedBox(height: 8),
                  const LinearProgressIndicator(),
                  const SizedBox(height: 16),
                  const Text('Determinate Progress (75%)'),
                  const SizedBox(height: 8),
                  const LinearProgressIndicator(value: 0.75),
                ],
              ),
            ),

            // Icons Section
            _buildSection(
              title: 'Icons',
              child: Wrap(
                spacing: 16,
                runSpacing: 16,
                children: [
                  _buildIconDemo(Icons.home, 'Home'),
                  _buildIconDemo(Icons.settings, 'Settings'),
                  _buildIconDemo(Icons.person, 'Person'),
                  _buildIconDemo(Icons.favorite, 'Favorite'),
                  _buildIconDemo(Icons.star, 'Star'),
                  _buildIconDemo(Icons.notifications, 'Notifications'),
                  _buildIconDemo(Icons.search, 'Search'),
                  _buildIconDemo(Icons.menu, 'Menu'),
                ],
              ),
            ),

            // List Items Section
            _buildSection(
              title: 'List Items',
              child: Column(
                children: [
                  ListTile(
                    leading: const CircleAvatar(child: Text('A')),
                    title: const Text('List Item with Avatar'),
                    subtitle: const Text('This is a subtitle'),
                    trailing: const Icon(Icons.more_vert),
                    onTap: () => _showSnackBar('List item tapped'),
                  ),
                  const Divider(),
                  ListTile(
                    leading: const Icon(Icons.email),
                    title: const Text('Email'),
                    subtitle: const Text('user@example.com'),
                    trailing: const Badge(
                      label: Text('3'),
                      child: Icon(Icons.notifications),
                    ),
                    onTap: () => _showSnackBar('Email item tapped'),
                  ),
                  const Divider(),
                  ListTile(
                    leading: const Icon(Icons.phone),
                    title: const Text('Phone'),
                    subtitle: const Text('+1 (555) 123-4567'),
                    onTap: () => _showSnackBar('Phone item tapped'),
                  ),
                ],
              ),
            ),

            const SizedBox(height: 32),
          ],
        ),
      ),
    );
  }

  Widget _buildSection({required String title, required Widget child}) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 16),
          child: Text(
            title,
            style: Theme.of(
              context,
            ).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.bold),
          ),
        ),
        child,
        const SizedBox(height: 24),
      ],
    );
  }

  Widget _buildColorCard(String name, Color color) {
    return Container(
      width: 100,
      height: 60,
      decoration: BoxDecoration(
        color: color,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: Colors.grey.withValues(alpha: 0.3)),
      ),
      child: Center(
        child: Text(
          name,
          style: TextStyle(
            color: color.computeLuminance() > 0.5 ? Colors.black : Colors.white,
            fontWeight: FontWeight.bold,
            fontSize: 12,
          ),
          textAlign: TextAlign.center,
        ),
      ),
    );
  }

  Widget _buildIconDemo(IconData icon, String label) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icon, size: 32),
        const SizedBox(height: 4),
        Text(label, style: Theme.of(context).textTheme.bodySmall),
      ],
    );
  }
}
