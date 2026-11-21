package instrumented;
import equiv.checking.symbex.UnInterpreted;
public class SolutionV2 {
    public static int ardiffObserveObject(int[] ardiffFields) {
        State ardiffObject = null;
        if (ardiffFields != null) {
            ardiffObject = new State();
            ardiffObject.value = ardiffFields[0];
        }
        int ardiffReturn = snippet(ardiffObject);
        if (ardiffObject != null) {
            ardiffFields[0] = ardiffObject.value;
        }
        return ardiffReturn;
    }
    public static int snippet(State item) {
 return 0;
}
    static class State {
        int value;
    }
}
