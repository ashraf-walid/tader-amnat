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
    // 1. التوثيق والتحقق من هوية المستخدم واستخراج كود الحساب من الـ Token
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

    // 2. البحث في مجموعة accountdatas عن الحساب الذي يطابق accountCode
    // أولاً: تطابق تام
    let account = await AccountData.findOne({
      accountCode: clientCodeStr,
    }).lean();

    // ثانياً: إذا لم يُعثر على الحساب، البحث بنمط يبدأ بكود العميل ويليه رقم أو رقمين في النهاية
    if (!account) {
      account = await AccountData.findOne({
        accountCode: { $regex: `^${clientCodeStr}\\d{1,2}$` },
      }).lean();

      // تحديث تلقائي لكود العميل في جدول المستخدمين ليتطابق مع الكود الجديد مستقبلاً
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

    // ثالثاً: الاتجاه العكسي — كود العميل المسجل أطول من كود الملف برقم أو
    // رقمين (نفس اتجاه "الأقصر" في مطابقة الربط ثنائية الاتجاه). لا يُقبل
    // إلا إذا ثبت أنه نفس الحساب: تطابق الاسم الرسمي المخزن للمستخدم مع
    // اسم الحساب في الملف، أو وجود مرشح وحيد لا بديل له.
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

          // تحديث تلقائي لكود العميل ليطابق كود الشركة الفعلي مستقبلاً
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

    // جلب تاريخ الفترة باستخدام الكود الفعلي للحساب
    const activeCode = account.accountCode || clientCodeStr;

    // ختم "آخر فتح لكشف الحساب" على حساب العميل نفسه — حقل واحد فقط،
    // يُحدّث في الخلفية وبحد أقصى مرة كل ١٠ دقائق، ولا يُختم أثناء المعاينة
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

    // 3. إرجاع كافة البيانات المالية والعمليات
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
