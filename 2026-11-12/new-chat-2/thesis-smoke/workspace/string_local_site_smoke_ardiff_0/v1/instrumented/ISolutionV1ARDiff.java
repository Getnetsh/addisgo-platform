package instrumented;
import equiv.checking.symbex.UnInterpreted;
public class ISolutionV1ARDiff{
    public static int ardiffObserveString(int[] ardiffCodeUnits) {
        String ardiffText = null;
        if (ardiffCodeUnits != null) {
            char[] units = new char[ardiffCodeUnits.length];
            for (int i = 0; i < units.length; i++) {
                units[i] = (char) (ardiffCodeUnits[i] + 32);
            }
            ardiffText = new String(units, 0, units.length);
        }
        return pick(ardiffText);
    }
    public static int pick(String s) { return s != null && s.length() >= 2 ? s.charAt(0) : 0; }
public static int ardiffObserveString_sym(int Unp0_0,int Unp0_1,int Unp0_2,int Unp0_len,int UnpArrayResult){
int[] Unp0;
if (Unp0_len < 0) Unp0 = null;
else if (Unp0_len <= 0) Unp0 = new int[]{};
else if (Unp0_len == 1) Unp0 = new int[]{Unp0_0};
else if (Unp0_len == 2) Unp0 = new int[]{Unp0_0,Unp0_1};
else Unp0 = new int[]{Unp0_0,Unp0_1,Unp0_2};
try {
if (!(Unp0 == null || ((Unp0.length <= 0 || (Unp0[0] >= 0 && Unp0[0] <= 94)) && (Unp0.length <= 1 || (Unp0[1] >= 0 && Unp0[1] <= 94)) && (Unp0.length <= 2 || (Unp0[2] >= 0 && Unp0[2] <= 94))))) return 1;
} catch (NullPointerException ardiffUndefinedPrecondition) { return 1; }
int ardiffResult = ardiffObserveString(Unp0);
if (UnpArrayResult <= 0) return ardiffResult;
if (UnpArrayResult == 5) return Unp0 != null && Unp0.length > 0 ? Unp0[0] : 0;
if (UnpArrayResult == 6) return Unp0 != null && Unp0.length > 1 ? Unp0[1] : 0;
if (UnpArrayResult == 7) return Unp0 != null && Unp0.length > 2 ? Unp0[2] : 0;
return 0;
}
public static void main(String[] args){
ISolutionV1ARDiff temp = new ISolutionV1ARDiff();
temp.ardiffObserveString_sym(1,1,1,3,0);
}
}
