import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import AccountData from "@/models/AccountData";
import Settings from "@/models/Settings";
import User from "@/models/User";
import { requireAuth, AuthError } from "@/lib/auth";
import { shorterCodeCandidates, pickShorterCodeMatch } from "@/lib/codeMatch";

export const dynamic = "force-dynamic";

/**
 * GET /api/client/balance
 * Gets the openingBalance.debit for the accountCode carried in the user's token.
 */
export async function GET(request) {
  try {
    // 1. Authentication, verifying the user's identity, and extracting the account code from the Token
    const decoded = requireAuth(request);

    if (!decoded.accountCode) {
      const roleLower = String(decoded.role || "").toLowerCase();
      const isStaff = ["admin", "owner", "employee"].includes(roleLower);

      let message = "لا يوجد كود حساب مرتبط بحسابك حالياً. يرجى مراجعة الإدارة لربط كود العميل الخاص بك.";
      if (roleLower === "owner") {
        message = "حسابك مسجل كمالك للتطبيق. صفحة كشف الحساب هذه مخصصة للعملاء فقط.";
      } else if (roleLower === "admin") {
        message = "حسابك مسجل كمدير للنظام (Admin). صفحة كشف الحساب هذه مخصصة للعملاء فقط.";
      } else if (roleLower === "employee") {
        message = "حسابك مسجل كموظف في النظام. صفحة كشف الحساب هذه مخصصة للعملاء فقط.";
      }

      return NextResponse.json({
        success: true,
        hasAccountCode: false,
        isStaff,
        message,
      });
    }

    await connectToDatabase();

    const clientCodeStr = String(decoded.accountCode);

    // 2. Search the accountdatas collection for the account matching accountCode
    // First: exact match
    let account = await AccountData.findOne({
      accountCode: clientCodeStr,
    }).lean();

    // Second: if the account is not found, search by a pattern starting with the client code followed by one or two digits at the end
    if (!account) {
      account = await AccountData.findOne({
        accountCode: { $regex: `^${clientCodeStr}\\d{1,2}$` },
      }).lean();

      // Automatically update the client code in the users table to match the new code going forward
      if (account && (decoded.userId || decoded.id)) {
        const userId = decoded.userId || decoded.id;
        const newCodeNum = Number(account.accountCode);
        if (!isNaN(newCodeNum)) {
          User.findByIdAndUpdate(userId, { accountCode: newCodeNum })
            .then(() => {
              console.log(
                `✅ تم تحديث كود العميل تلقائياً للمستخدم ${userId} من ${clientCodeStr} إلى ${account.accountCode}`
              );
            })
            .catch((err) => {
              console.error("⚠️ فشل التحديث التلقائي لكود العميل:", err);
            });
        }
      }
    }

    // Third: the reverse direction — the recorded client code is longer than the file code by one or
    // two digits (the same "shorter" direction as in two-way link matching). It is accepted
    // only if it is proven to be the same account: the user's stored official name matching
    // the account name in the file, or there being a single candidate with no alternative.
    if (!account) {
      const shorterCodes = shorterCodeCandidates(clientCodeStr);
      if (shorterCodes.length) {
        const candidates = await AccountData.find({
          accountCode: { $in: shorterCodes },
        }).lean();
        if (candidates.length) {
          const userId = decoded.userId || decoded.id;
          const userDoc = userId
            ? await User.findById(userId).select("linkedAccountName").lean()
            : null;
          account = pickShorterCodeMatch(
            clientCodeStr,
            candidates,
            userDoc?.linkedAccountName || ""
          );

          // Automatically update the client code to match the company's actual code going forward
          if (account && userId) {
            const newCodeNum = Number(account.accountCode);
            if (!isNaN(newCodeNum)) {
              User.findByIdAndUpdate(userId, { accountCode: newCodeNum })
                .then(() => {
                  console.log(
                    `✅ تم تحديث كود العميل تلقائياً للمستخدم ${userId} من ${clientCodeStr} إلى ${account.accountCode}`
                  );
                })
                .catch((err) => {
                  console.error("⚠️ فشل التحديث التلقائي لكود العميل:", err);
                });
            }
          }
        }
      }
    }

    if (!account) {
      return NextResponse.json(
        {
          success: false,
          error: `لا توجد بيانات مالية لحسابك في آخر تحديث وارد من الشركة (كود الحساب: ${decoded.accountCode}). لو استمرت المشكلة، تواصل مع الإدارة.`,
        },
        { status: 404 }
      );
    }

    // Fetch the period date using the account's actual code
    const activeCode = account.accountCode || clientCodeStr;

    // Stamp "last statement opened" on the client's own account — a single field only,
    // updated in the background at most once every 10 minutes, and never stamped during impersonation
    const viewerId = decoded.userId || decoded.id;
    if (
      viewerId &&
      String(decoded.role || "").toLowerCase() === "client" &&
      !decoded.impersonatedBy
    ) {
      const now = new Date();
      const staleBefore = new Date(now.getTime() - 10 * 60 * 1000);
      User.updateOne(
        {
          _id: viewerId,
          $or: [
            { lastBalanceViewAt: null },
            { lastBalanceViewAt: { $exists: false } },
            { lastBalanceViewAt: { $lt: staleBefore } },
          ],
        },
        { $set: { lastBalanceViewAt: now } }
      ).catch((err) => console.error("Failed to stamp balance view:", err));
    }

    const dateRangeSetting = await Settings.findOne({ key: "dateRange" }).lean();

    // 3. Return all financial data and transactions
    return NextResponse.json({
      success: true,
      hasAccountCode: true,
      accountCode: activeCode,
      accountName: account.account,
      dateRange: dateRangeSetting?.value || "",
      openingBalance: account.openingBalance,
      totals: account.totals,
      closingBalance: account.closingBalance,
      transactions: account.transactions || [],
    });
  } catch (error) {
    console.error("GET /api/client/balance error:", error);
    if (error instanceof AuthError) {
      return NextResponse.json(
        { success: false, error: "غير مصرح، يرجى تسجيل الدخول أولاً" },
        { status: 401 }
      );
    }
    return NextResponse.json(
      { success: false, error: "حدث خطأ في الخادم أثناء جلب الرصيد" },
      { status: 500 }
    );
  }
}
