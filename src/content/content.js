// Import browser polyfill
import browserAPI from '../utils/browser-polyfill.js';

// Currency regex patterns
const CURRENCY_SYMBOLS = {
  // Major currency symbols
  'USD': '$',
  'EUR': '€',
  'GBP': '£',
  'JPY': '¥',
  'INR': '₹',
  'CNY': '¥',
  'AUD': 'A$',
  'CAD': 'C$',
  'CHF': 'Fr',
  'HKD': 'HK$',
  'SGD': 'S$',
  'NZD': 'NZ$',
  'ZAR': 'R',
  'RUB': '₽',
  'KRW': '₩',
  'THB': '฿',
  'MXN': 'Mex$',
  'BRL': 'R$',
  'PLN': 'zł',
  'SEK': 'kr',
  'NOK': 'kr',
  'DKK': 'kr',
  'ILS': '₪',
  'TRY': '₺',
  'SAR': '﷼',
  'AED': 'د.إ',
  'PHP': '₱',
  'CZK': 'Kč',
  'IDR': 'Rp',
  'MYR': 'RM',
  'HUF': 'Ft',
  'CLP': 'CLP$',
  'TWD': 'NT$',
  'ARS': '$',
  'COP': 'COL$',
  'PEN': 'S/',
  'VND': '₫',
  'UAH': '₴',
  'EGP': 'E£',
  'CRC': '₡',
  'QAR': 'QR',
  'NGN': '₦',
  'MAD': 'MAD',
  'KWD': 'KD',
  'BHD': 'BD',
  'OMR': 'OMR',
  'JOD': 'JD',
  'DZD': 'DA',
  'TND': 'DT',
  'LBP': 'L£',
  'PKR': '₨',
  'BDT': '৳',
  'KES': 'KSh',
  'GHS': 'GH₵',
  'UGX': 'USh',
  'TZS': 'TSh',
  'RWF': 'RF',
  'ETB': 'Br',
  'XAF': 'FCFA',
  'XOF': 'CFA',
  'XPF': 'CFPF',
  'BTC': '₿',
  'ETH': 'Ξ',
  'LTC': 'Ł',
  'XRP': 'XRP',
  'DOGE': 'Ð',
  'USDT': '₮',
  'BNB': 'BNB',
  'SOL': 'SOL',
  'ADA': 'ADA',
  'DOT': 'DOT',
  'TRX': 'TRX'
};

// Create a list of currency codes
const CURRENCY_CODES = Object.keys(CURRENCY_SYMBOLS);
const SYMBOLS = Object.values(CURRENCY_SYMBOLS);

// Store user's preferred currency and domain mappings
let targetCurrency = 'USD';
let domainMappings = {};
let currentDomain = window.location.hostname;

// Initialize the extension
function init() {
  // Get user's preferred currency and domain mappings from storage
  browserAPI.storage.local.get(['targetCurrency', 'domainMappings']).then(result => {
    if (result.targetCurrency) {
      targetCurrency = result.targetCurrency;
    }
    
    if (result.domainMappings) {
      domainMappings = result.domainMappings;
    }
    
    // Set up the selection handler
    document.addEventListener('mouseup', handleTextSelection);
  });

  // Listen for changes in storage
  browserAPI.storage.onChanged.addListener(function(changes, namespace) {
    if (changes.targetCurrency) {
      targetCurrency = changes.targetCurrency.newValue;
    }
    
    if (changes.domainMappings) {
      domainMappings = changes.domainMappings.newValue;
    }
  });
}

// Handle text selection
function handleTextSelection() {
  // Remove any existing conversion popups
  removeConversionPopups();
  
  // Get the selected text
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.toString().trim() === '') {
    return;
  }
  
  const selectedText = selection.toString().trim();
  
  // Try to parse the currency from the selected text
  const currencyInfo = parseCurrencyFromText(selectedText);
  
  if (currencyInfo) {
    // Show conversion popup
    showConversionPopup(currencyInfo.currencyCode, currencyInfo.value, selection);
  }
}

// Parse currency from text
function parseCurrencyFromText(text) {
  // Skip URLs and programming contexts
  if (text.includes('://') || text.includes('=') || text.includes('function') || text.includes('const ')) {
    return null;
  }
  
  // Skip standalone numbers without currency indicators
  if (/^\s*-?[\d,]+(\.\d+)?\s*$/.test(text)) {
    return null;
  }
  
  // Skip time formats
  if (/\d+:\d+\s*(am|pm|AM|PM)?/.test(text)) {
    return null;
  }
  
  // Pre-validate: Does the text contain any known currency symbol or code AND a number?
  // Only proceed if there's a clear currency indicator and a numeric value present.
  const containsCurrencySymbol = SYMBOLS.some(symbol => text.includes(symbol));
  const containsCurrencyCode = CURRENCY_CODES.some(code => 
    new RegExp(`\\b${code}\\b`, 'i').test(text) // Check for whole word code
  );
  const containsNumber = /[\d]/.test(text); // Check if text contains any digit

  // If the text doesn't contain both a currency indicator AND a number, return null
  if (!containsNumber || (!containsCurrencySymbol && !containsCurrencyCode)) {
    return null;
  }
  
  // Try to match currency code or symbol followed by number
  // e.g., $10, EUR 100, etc.
  // Ensure the number part is captured correctly, handling potential negative signs
  let match = text.match(new RegExp(`(${SYMBOLS.map(s => s.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&')).join('|')}|\\b(?:${CURRENCY_CODES.join('|')})\\b)\\s*(-?[\\d,]+(?:\\.\\d+)?)`, 'i'));
  
  if (match) {
    const value = normalizeAndParseFloat(match[2]);
    if (isNaN(value)) return null; // Skip if parsing failed
    const currencyInput1 = match[1];
    return {
      currencyCode: getCurrencyCode(currencyInput1),
      value: value
    };
  }
  
  // Try to match number followed by currency code or symbol
  // e.g., 10$, 100 EUR, etc.
  // Ensure the number part is captured correctly, handling potential negative signs
  match = text.match(new RegExp(`(-?[\\d,]+(?:\\.\\d+)?)\\s*(${SYMBOLS.map(s => s.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&')).join('|')}|\\b(?:${CURRENCY_CODES.join('|')})\\b)`, 'i'));
  
  if (match) {
    const value = normalizeAndParseFloat(match[1]);
    if (isNaN(value)) return null; // Skip if parsing failed
    const currencyInput2 = match[2];
   
    return {
      currencyCode: getCurrencyCode(currencyInput2), // Corrected index from 3 to 2
      value: value
    };
  }
  
  // Try to match parentheses for negative values (accounting style)
  // e.g., ($10.99), (€10.99), etc.
  match = text.match(new RegExp(`\\(\\s*(${SYMBOLS.map(s => s.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&')).join('|')}|\\b(?:${CURRENCY_CODES.join('|')})\\b)\\s*([\\d,]+(?:\\.\\d+)?)\\s*\\)`, 'i'));
  
  if (match) {
    const value = normalizeAndParseFloat(match[2]);
    if (isNaN(value)) return null; // Skip if parsing failed
    const currencyInput3 = match[1];
   
    return {
      currencyCode: getCurrencyCode(currencyInput3),
      value: -value // Negative value
    };
  }
  
  // Try to match parentheses for negative with currency after
  // e.g., (10.99$), (10.99 EUR), etc.
  match = text.match(new RegExp(`\\(\\s*([\\d,]+(?:\\.\\d+)?)\\s*(${SYMBOLS.map(s => s.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&')).join('|')}|\\b(?:${CURRENCY_CODES.join('|')})\\b)\\s*\\)`, 'i'));
  
  if (match) {
    const value = normalizeAndParseFloat(match[1]);
    if (isNaN(value)) return null; // Skip if parsing failed
    const currencyInput4 = match[2];
    return {
      currencyCode: getCurrencyCode(currencyInput4), // Corrected index from 3 to 2
      value: -value // Negative value
    };
  }
  
  return null;
}

// Normalize number string before parsing to handle different decimal/thousands separators
function normalizeAndParseFloat(numberString) {
  // Remove leading/trailing whitespace
  numberString = numberString.trim();

  // Check if the string contains both '.' and ','
  const hasPeriod = numberString.includes('.');
  const hasComma = numberString.includes(',');

  let normalizedString;

  if (hasPeriod && hasComma) {
    // Ambiguous case: Assume the last separator is the decimal one
    const lastPeriodIndex = numberString.lastIndexOf('.');
    const lastCommaIndex = numberString.lastIndexOf(',');

    if (lastCommaIndex > lastPeriodIndex) {
      // Comma is likely decimal (e.g., 1.234,56) -> remove periods, replace comma with period
      normalizedString = numberString.replace(/\./g, '').replace(',', '.');
    } else {
      // Period is likely decimal (e.g., 1,234.56) -> remove commas
      normalizedString = numberString.replace(/,/g, '');
    }
  } else if (hasComma) {
    // Only comma present. Check if multiple commas exist.
    const commaCount = (numberString.match(/,/g) || []).length;
    if (commaCount > 1 && numberString.lastIndexOf(',') < numberString.length - 3) {
        // Multiple commas, and the last one is NOT near the end (likely thousands separators, e.g., 1,234,567) -> remove commas
        normalizedString = numberString.replace(/,/g, '');
    } else {
        // Single comma, or multiple commas with the last one acting as decimal (e.g., 1,234.56 or 76,95) -> remove thousands (.), replace decimal (,)
        normalizedString = numberString.replace(/\./g, '').replace(',', '.');
    }
  } else if (hasPeriod) {
     // Only period present. Check if multiple periods exist.
     const periodCount = (numberString.match(/\./g) || []).length;
     if (periodCount > 1 && numberString.lastIndexOf('.') < numberString.length - 3) {
        // Multiple periods, and the last one is NOT near the end (likely thousands separators, e.g., 1.234.567) -> remove periods
         normalizedString = numberString.replace(/\./g, '');
     } else if (periodCount > 1) {
        // Multiple periods with the last one as decimal (e.g. 1.234.56) -> remove all but last period
        const lastPeriodIndex = numberString.lastIndexOf('.');
        normalizedString = numberString.substring(0, lastPeriodIndex).replace(/\./g, '') + '.' + numberString.substring(lastPeriodIndex + 1);
     }
      else {
        // Single period, treat as decimal -> standard format, remove potential commas
        normalizedString = numberString.replace(/,/g, '');
     }
  } else {
    // No separator, standard format (e.g., 1234) -> remove potential commas
    normalizedString = numberString.replace(/,/g, '');
  }

  // Remove any remaining non-numeric characters except the decimal point and potential negative sign at the beginning
  // Allow negative sign only at the start
  normalizedString = normalizedString.replace(/(?!^)-/g, ''); // Remove '-' not at the start
  normalizedString = normalizedString.replace(/[^\d.-]/g, ''); // Remove other non-numeric chars


  // Final check for validity before parsing
  const parsedValue = parseFloat(normalizedString);
  if (isNaN(parsedValue)) {
      console.warn(`Could not parse normalized number: "${normalizedString}" (original: "${numberString}")`);
      return NaN; // Return NaN if parsing still fails
  }

  return parsedValue;
}

function getMappingDomain(domain) {
    // Progressively remove the subdomain until a mapping is found
    while (domain) {
        if (domain in domainMappings) {
            return domain;
        }
        const nextDot = domain.indexOf('.');
        // Exit the loop if no more subdomains exist
        if (nextDot === -1) {
            break;
        }
        // Remove the subdomain
        domain = domain.substring(nextDot + 1);
    }
    return null;
}

// Get currency code from symbol or code
function getCurrencyCode(text) {
  // More robust check for invalid input (null, undefined, or not a string)
  if (text == null || typeof text !== 'string') { 
    console.warn('getCurrencyCode received invalid input:', text);
    return 'USD'; // Default to USD if input is invalid
  }
  
  text = text.trim().toUpperCase();
  
  // If it's already a currency code
  if (CURRENCY_CODES.includes(text)) {
    return text;
  }
  
  // Find the currency code for the symbol
  for (const [code, symbol] of Object.entries(CURRENCY_SYMBOLS)) {
    if (text === symbol) {
      // Check if we have a domain-specific mapping for this symbol
      let mappingDomain;
      if (text === '$' && (mappingDomain = getMappingDomain(currentDomain))) {
        return domainMappings[mappingDomain];
      }
      return code;
    }
  }
  
  // Default to USD if we can't determine the currency
  return 'USD';
}

// Show conversion popup
function showConversionPopup(fromCurrency, amount, selection) {
  // Create popup
  const popup = document.createElement('div');
  popup.className = 'currency-conversion-popup';
  popup.textContent = 'Loading...';
  
  // Position the popup near the selection
  const range = selection.getRangeAt(0);
  const rect = range.getBoundingClientRect();
  popup.style.position = 'absolute';
  popup.style.left = `${rect.left + window.scrollX}px`;
  popup.style.top = `${rect.bottom + window.scrollY + 5}px`;
  popup.style.backgroundColor = '#333333';
  popup.style.color = '#FFFFFF';
  popup.style.padding = '5px 15px';
  popup.style.borderRadius = '4px';
  popup.style.boxShadow = '0 2px 5px rgba(0, 0, 0, 0.2)';
  popup.style.zIndex = '9999';
  popup.style.fontSize = '14px';
  popup.style.minWidth = '200px'; // Ensure minimum width for the popup
  
  // Add close button
  const closeButton = document.createElement('span');
  closeButton.textContent = '×';
  closeButton.style.position = 'absolute';
  closeButton.style.top = '5px';
  closeButton.style.right = '8px';
  closeButton.style.cursor = 'pointer';
  closeButton.style.fontSize = '18px';
  closeButton.style.fontWeight = 'bold';
  closeButton.style.width = '18px';
  closeButton.style.height = '18px';
  closeButton.style.lineHeight = '18px';
  closeButton.style.textAlign = 'center';
  closeButton.style.borderRadius = '50%';
  closeButton.style.backgroundColor = 'rgba(255, 255, 255, 0.2)';
  closeButton.style.padding = '0';
  closeButton.style.zIndex = '10000'; // Ensure it's above other content
  closeButton.addEventListener('click', () => popup.remove());
  closeButton.addEventListener('mouseover', () => {
    closeButton.style.backgroundColor = 'rgba(255, 255, 255, 0.4)';
  });
  closeButton.addEventListener('mouseout', () => {
    closeButton.style.backgroundColor = 'rgba(255, 255, 255, 0.2)';
  });
  popup.appendChild(closeButton);
  
  document.body.appendChild(popup);
  
  // Convert the currency
  convertCurrency(fromCurrency, targetCurrency, amount)
    .then(convertedValue => {
      if (popup.parentNode) { // Check if popup still exists
        // Format the original amount using proper locale and currency formatting
        const formattedOriginalAmount = amount.toLocaleString(getLocaleForCurrency(fromCurrency), {
          style: 'currency',
          currency: fromCurrency
        });
        
        // Format the converted amount using proper locale and currency formatting
        const formattedConvertedValue = convertedValue.toLocaleString(getLocaleForCurrency(targetCurrency), {
          style: 'currency',
          currency: targetCurrency
        });
        
        // Create the main content
        popup.textContent = '';
        
        // Check if we're using a domain-specific mapping for this domain
        const mappingDomain = getMappingDomain(currentDomain);
        if (mappingDomain && fromCurrency === domainMappings[mappingDomain]) {
          const mappingBadge = document.createElement('div');
          mappingBadge.textContent = `Using ${fromCurrency} for ${mappingDomain}`;
          mappingBadge.style.fontSize = '10px';
          mappingBadge.style.color = '#8aff8a';
          mappingBadge.style.marginBottom = '5px';
          mappingBadge.style.fontStyle = 'italic';
          popup.appendChild(mappingBadge);
        }
        
        // Add the conversion text
        const conversionText = document.createElement('div');
        conversionText.textContent = `${formattedOriginalAmount} = ${formattedConvertedValue}`;
        conversionText.style.fontWeight = 'bold';
        conversionText.style.paddingRight = '20px'; // Add padding to prevent overlap with close button
        popup.appendChild(conversionText);
        
        // Re-add the close button
        popup.appendChild(closeButton);
      }
    })
    .catch(error => {
      if (popup.parentNode) { // Check if popup still exists
        popup.textContent = `Error: Could not convert currency`;
        popup.appendChild(closeButton); // Re-add the close button
        console.error('Currency conversion error:', error);
      }
    });
    
  // Close popup when clicking outside
  document.addEventListener('mousedown', function closePopupOnClickOutside(e) {
    if (!popup.contains(e.target)) {
      popup.remove();
      document.removeEventListener('mousedown', closePopupOnClickOutside);
    }
  });
}

// Remove all conversion popups
function removeConversionPopups() {
  const popups = document.querySelectorAll('.currency-conversion-popup');
  popups.forEach(popup => popup.remove());
}

// Convert currency using the API
async function convertCurrency(fromCurrency, toCurrency, amount) {
  // Check if we have cached rates
  const cachedRate = await getCachedRate(fromCurrency, toCurrency);
  if (cachedRate !== null) {
    return amount * cachedRate;
  }
  
  // If not cached, fetch from API
  try {
    const response = await fetch(`https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/${fromCurrency.toLowerCase()}.json`);
    const data = await response.json();
    
    if (!data[fromCurrency.toLowerCase()]) {
      throw new Error(`Currency ${fromCurrency} not found in API response`);
    }
    
    const rates = data[fromCurrency.toLowerCase()];
    const rate = rates[toCurrency.toLowerCase()];
    
    if (!rate) {
      throw new Error(`Exchange rate for ${toCurrency} not found`);
    }
    
    // Cache the rate
    await cacheRate(fromCurrency, toCurrency, rate);
    
    return amount * rate;
  } catch (error) {
    console.error('Error fetching currency data:', error);
    throw error;
  }
}

// Get cached exchange rate
async function getCachedRate(fromCurrency, toCurrency) {
  const result = await browserAPI.storage.local.get(['rates', 'ratesExpiry']);
  const now = Date.now();
  const rates = result.rates || {};
  const expiry = result.ratesExpiry || 0;
  
  // Check if cache is expired (24 hours)
  if (now > expiry) {
    return null;
  }
  
  // Check if we have the rate cached
  const fromRates = rates[fromCurrency.toLowerCase()];
  if (fromRates && fromRates[toCurrency.toLowerCase()]) {
    return fromRates[toCurrency.toLowerCase()];
  } else {
    return null;
  }
}

// Get locale for currency
function getLocaleForCurrency(currencyCode) {
  // Map of currency codes to their most common locales
  const currencyLocaleMap = {
    'USD': 'en-US',
    'EUR': 'de-DE',
    'GBP': 'en-GB',
    'JPY': 'ja-JP',
    'CNY': 'zh-CN',
    'INR': 'en-IN',
    'AUD': 'en-AU',
    'CAD': 'en-CA',
    'CHF': 'de-CH',
    'HKD': 'zh-HK',
    'SGD': 'zh-SG',
    'NZD': 'en-NZ',
    'ZAR': 'en-ZA',
    'RUB': 'ru-RU',
    'KRW': 'ko-KR',
    'THB': 'th-TH',
    'MXN': 'es-MX',
    'BRL': 'pt-BR',
    'PLN': 'pl-PL',
    'SEK': 'sv-SE',
    'NOK': 'no-NO',
    'DKK': 'da-DK',
    'ILS': 'he-IL',
    'TRY': 'tr-TR',
    'SAR': 'ar-SA',
    'AED': 'ar-AE',
    'PHP': 'en-PH',
    'CZK': 'cs-CZ',
    'IDR': 'id-ID',
    'MYR': 'ms-MY',
    'HUF': 'hu-HU',
    'CLP': 'es-CL',
    'TWD': 'zh-TW',
    'ARS': 'es-AR',
    'COP': 'es-CO',
    'PEN': 'es-PE',
    'VND': 'vi-VN',
    'UAH': 'uk-UA',
    'EGP': 'ar-EG',
    'CRC': 'es-CR',
    'QAR': 'ar-QA',
    'NGN': 'en-NG',
    'MAD': 'ar-MA',
    'KWD': 'ar-KW',
    'BHD': 'ar-BH',
    'OMR': 'ar-OM',
    'JOD': 'ar-JO',
    'DZD': 'ar-DZ',
    'TND': 'ar-TN',
    'LBP': 'ar-LB',
    'PKR': 'ur-PK',
    'BDT': 'bn-BD',
    'KES': 'sw-KE',
    'GHS': 'en-GH',
    'UGX': 'en-UG',
    'TZS': 'sw-TZ',
    'RWF': 'rw-RW',
    'ETB': 'am-ET',
    'XAF': 'fr-CM',
    'XOF': 'fr-SN',
    'XPF': 'fr-PF'
  };
  
  // Return the locale for the currency code, or default to 'en-US' if not found
  return currencyLocaleMap[currencyCode] || 'en-US';
}

// Cache exchange rate
async function cacheRate(fromCurrency, toCurrency, rate) {
  const result = await browserAPI.storage.local.get(['rates']);
  const rates = result.rates || {};
  
  // Initialize currency object if it doesn't exist
  if (!rates[fromCurrency.toLowerCase()]) {
    rates[fromCurrency.toLowerCase()] = {};
  }
  
  // Set the rate
  rates[fromCurrency.toLowerCase()][toCurrency.toLowerCase()] = rate;
  
  // Set expiry to 24 hours from now
  const expiry = Date.now() + (24 * 60 * 60 * 1000);
  
  // Save to storage
  return browserAPI.storage.local.set({
    rates: rates,
    ratesExpiry: expiry
  });
}

// Initialize when the DOM is fully loaded
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
