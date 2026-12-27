import 'package:flutter/material.dart';
import 'package:phone_form_field/phone_form_field.dart';

class IntlPhoneInput extends StatefulWidget {
  final Function(PhoneNumber) onInputChanged;
  final Function(bool) onInputValidated;
  final String? errorMessage;
  final FocusNode? focusNode;
  final PhoneNumber? initialValue;
  final bool isRequired;

  const IntlPhoneInput({
    super.key,
    required this.onInputChanged,
    required this.onInputValidated,
    this.errorMessage,
    this.focusNode,
    this.initialValue,
    this.isRequired = false,
  });

  @override
  State<IntlPhoneInput> createState() => _IntlPhoneInputState();
}

class _IntlPhoneInputState extends State<IntlPhoneInput> {
  // Controller for the phone field
  late PhoneController _phoneController;

  // Track if the number is valid
  bool _isValid = false;

  @override
  void initState() {
    super.initState();

    // Initialize controller with initial value if provided
    _phoneController = PhoneController(
      initialValue:
          widget.initialValue ?? PhoneNumber(isoCode: IsoCode.US, nsn: ""),
    );
    _phoneController.addListener(_onPhoneNumberChanged);

    // Validate initial value if provided
    if (widget.initialValue != null) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        _onPhoneNumberChanged();
      });
    }
  }

  @override
  void didUpdateWidget(IntlPhoneInput oldWidget) {
    super.didUpdateWidget(oldWidget);

    // Update controller value if initialValue changed
    if (widget.initialValue != oldWidget.initialValue) {
      if (widget.initialValue != null) {
        _phoneController.value = widget.initialValue!;
      } else {
        _phoneController.value = PhoneNumber(isoCode: IsoCode.US, nsn: "");
      }
    }
  }

  @override
  void dispose() {
    _phoneController.removeListener(_onPhoneNumberChanged);
    _phoneController.dispose();
    super.dispose();
  }

  void _onPhoneNumberChanged() {
    final isValid = _validateNumber(_phoneController.value) == null;

    if (isValid != _isValid) {
      setState(() {
        _isValid = isValid;
      });
    }

    // Defer parent callbacks to after build phase
    WidgetsBinding.instance.addPostFrameCallback((_) {
      widget.onInputChanged(_phoneController.value);
      widget.onInputValidated(isValid);
    });
  }

  String? _validateNumber(PhoneNumber? number) {
    if (number == null || number.nsn.trim().isEmpty) {
      return widget.isRequired ? 'You must enter a value' : null;
    }
    return RegExp(r'^\+[1-9]\d{6,14}$').hasMatch(number.international)
        ? null
        : 'Invalid phone number';
  }

  static final List<IsoCode> mainCountries = [
    IsoCode.US, // United States
    IsoCode.GB, // United Kingdom
    IsoCode.CA, // Canada
    IsoCode.DE, // Germany
    IsoCode.FR, // France
    IsoCode.IT, // Italy
    IsoCode.AT, // Austria
    IsoCode.AU, // Australia
    IsoCode.CH, // Switzerland
    IsoCode.SE, // Sweden
    IsoCode.JP, // Japan
    IsoCode.SG, // Singapore
    IsoCode.BE, // Belgium
    IsoCode.DK, // Denmark
    IsoCode.NL, // Netherlands
    IsoCode.NZ, // New Zealand
    IsoCode.CN, // China
    IsoCode.NO, // Norway
    IsoCode.PL, // Poland
    IsoCode.ES, // Spain
  ];

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return PhoneFormField(
      controller: _phoneController,
      focusNode: widget.focusNode,

      validator: _validateNumber,

      // Country selector configuration
      countrySelectorNavigator: CountrySelectorNavigator.bottomSheet(
        // countries: sortedCountries,
        // sortCountries:
        favorites: mainCountries,
      ),

      // Display configuration
      isCountrySelectionEnabled: true,
      isCountryButtonPersistent: true,

      // Country button appearance
      countryButtonStyle: const CountryButtonStyle(
        showFlag: true,
        showDialCode: true,
        showIsoCode: false,
        flagSize: 16,
      ),

      // Main field decoration
      decoration: InputDecoration(
        labelText: 'Phone Number',
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(8),
          borderSide: BorderSide(
            color: widget.errorMessage != null
                ? theme.colorScheme.error
                : theme.dividerColor,
          ),
        ),
        errorText: widget.errorMessage,
        contentPadding: const EdgeInsets.symmetric(
          horizontal: 16,
          vertical: 16,
        ),
      ),

      // Additional options
      enabled: true,
      autovalidateMode: AutovalidateMode.onUserInteraction,
    );
  }
}
