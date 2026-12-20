/**
 * 🔄 Merge base balances (30/06) with new HTML file balances
 * 
 * This file contains the logic for merging the base 30/06 file balances
 * with the balances extracted from a new HTML file
 * 
 * ⚠️ Important note: when merging is used, all old manual transactions will be deleted
 * and it starts over with the merged balances only.
 */

import { parseAccountingHTML } from './parser';

/**
 * Load the base balances file (30/06) from the public folder
 * @returns {Promise<Object>}
 */
async function loadBaseBalances() {
  try {
    const response = await fetch('/base-balances-30-06.json');
    if (!response.ok) {
      throw new Error('فشل في تحميل ملف الأرصدة الأساسية');
    }
    const baseData = await response.json();
    console.log('✅ تم تحميل ملف الأرصدة الأساسية:', {
      accountsCount: baseData.accountsCount || baseData.data?.length || 0,
      dateRange: baseData.dateRange
    });
    return baseData;
  } catch (error) {
    console.error('❌ خطأ في تحميل ملف الأرصدة الأساسية:', error);
    throw error;
  }
}

/**
 * Merge two balances (sum all fields)
 * @param {Object} baseBalance - the base balance from the 30/06 file
 * @param {Object} newBalance - the new balance from the uploaded file
 * @returns {Object} - the merged balance
 */
function mergeBalanceFields(baseBalance, newBalance) {
  return {
    debit: (baseBalance?.debit || 0) + (newBalance?.debit || 0),
    credit: (baseBalance?.credit || 0) + (newBalance?.credit || 0)
  };
}

/**
 * Merge a single account (base balances + new balances)
 * @param {Object} baseAccount - the account from the 30/06 file
 * @param {Object} newAccount - the account from the new file (if present)
 * @returns {Object} - the merged account
 */
function mergeAccount(baseAccount, newAccount) {
  // If the account is not in the new file, use the 30/06 balances as they are
  if (!newAccount) {
    console.log(`📌 الحساب ${baseAccount.accountCode} موجود فقط في 30/06، سيتم الاحتفاظ بأرصدته`);
    return { ...baseAccount };
  }

  // Merge the balances (sum all fields)
  const mergedAccount = {
    accountCode: baseAccount.accountCode,
    account: baseAccount.account, // use the account name from the base file
    openingBalance: mergeBalanceFields(
      baseAccount.openingBalance,
      newAccount.openingBalance
    ),
    totals: mergeBalanceFields(
      baseAccount.totals,
      newAccount.totals
    ),
    closingBalance: mergeBalanceFields(
      baseAccount.closingBalance,
      newAccount.closingBalance
    )
  };

  console.log(`✅ تم دمج الحساب ${baseAccount.accountCode}:`, {
    base: baseAccount.closingBalance,
    new: newAccount.closingBalance,
    merged: mergedAccount.closingBalance
  });

  return mergedAccount;
}

/**
 * Merge a new HTML file with the base balances (30/06)
 * @param {File} htmlFile - the new HTML file from the accounting system
 * @returns {Promise<{data: Array, dateRange: string, mergeInfo: Object}>}
 */
export async function mergeHTMLWithBaseBalances(htmlFile) {
  try {
    console.log('🔄 بدء عملية الدمج...');

    // 1. Load base balances (30/06)
    const baseBalancesData = await loadBaseBalances();
    const baseAccounts = baseBalancesData.data || [];

    if (!baseAccounts || baseAccounts.length === 0) {
      throw new Error('لا توجد حسابات في ملف الأرصدة الأساسية');
    }

    // 2. Parse new HTML file
    const { data: newAccounts, dateRange: newDateRange } = await parseAccountingHTML(htmlFile);

    if (!newAccounts || newAccounts.length === 0) {
      throw new Error('لم يتم العثور على حسابات في الملف الجديد');
    }

    console.log('📊 إحصائيات قبل الدمج:', {
      baseAccountsCount: baseAccounts.length,
      newAccountsCount: newAccounts.length
    });

    // 3. Build a Map of the new accounts for easy lookup
    const newAccountsMap = new Map();
    newAccounts.forEach(account => {
      newAccountsMap.set(account.accountCode, account);
    });

    // 4. Merge accounts
    const mergedAccounts = [];
    let mergedCount = 0;
    let onlyInBaseCount = 0;

    for (const baseAccount of baseAccounts) {
      const newAccount = newAccountsMap.get(baseAccount.accountCode);
      
      if (newAccount) {
        // Account is in both files → merge
        mergedAccounts.push(mergeAccount(baseAccount, newAccount));
        mergedCount++;
      } else {
        // Account is only in 30/06 → keep it as is
        mergedAccounts.push({ ...baseAccount });
        onlyInBaseCount++;
      }
    }

    // 5. Add new accounts that are only in the new file (if any)
    let onlyInNewCount = 0;
    const baseAccountCodes = new Set(baseAccounts.map(acc => acc.accountCode));
    
    for (const newAccount of newAccounts) {
      if (!baseAccountCodes.has(newAccount.accountCode)) {
        console.log(`🆕 حساب جديد: ${newAccount.accountCode} موجود فقط في الملف الجديد`);
        mergedAccounts.push({ ...newAccount });
        onlyInNewCount++;
      }
    }

    // 6. Merge info
    const mergeInfo = {
      totalAccounts: mergedAccounts.length,
      mergedAccounts: mergedCount,
      onlyInBase: onlyInBaseCount,
      onlyInNew: onlyInNewCount,
      baseDateRange: baseBalancesData.dateRange,
      newDateRange: newDateRange
    };

    console.log('✅ اكتملت عملية الدمج بنجاح:', mergeInfo);

    // 7. Create combined date range
    const combinedDateRange = `${baseBalancesData.dateRange} + ${newDateRange}`;

    return {
      data: mergedAccounts,
      dateRange: combinedDateRange,
      mergeInfo
    };

  } catch (error) {
    console.error('❌ خطأ في عملية الدمج:', error);
    throw error;
  }
}

/**
 * Helper to check whether the base balances file exists
 * @returns {Promise<boolean>}
 */
export async function checkBaseBalancesExists() {
  try {
    const response = await fetch('/base-balances-30-06.json', { method: 'HEAD' });
    return response.ok;
  } catch (error) {
    return false;
  }
}
