package instrumented;
import equiv.checking.symbex.UnInterpreted;
public class SolutionV1 {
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
}
